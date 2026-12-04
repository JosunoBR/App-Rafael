const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/rbac.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const { balanceAtDateSql } = require('../services/storeCashBalance.service');
const { EXPENSE_TYPES } = require('../migrations/storeExpenseTypes');

const router = Router();
router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'no-store'); res.json(await work(req)); }
  catch (error) { if ((error.status || 500) >= 500) console.error('[fechamentos]', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o fechamento.' }); }
};
const cents = value => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || Math.round(value * 100) !== value * 100 && Math.abs(Math.round(value * 100) - value * 100) > 0.00001) throw fail('Valor monetário inválido.');
  return Math.round(value * 100);
};
const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
const businessDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isDirector = user => ['root', 'diretoria'].includes(user.role) || user.id === 'usr_root';
const allowedStore = (req, storeId) => isDirector(req.user) || (req.user.role === 'unidade' && req.user.storeId === storeId);
const correctionAccess = requirePermission('nav:units_conference', 'faturamento');
const cashAccess = requirePermission('nav:units_cash', 'faturamento');
const correctionSources = ['dinheiro','pixKais','pixStone','pixCnpj','cartaoDebito','cartaoCredito'];
const correctionReason = reason => typeof reason === 'string' && reason.trim().length >= 5 && reason.length <= 2000;

router.get('/', (req,res,next) => requirePermission(req.user.role === 'unidade' ? 'nav:store_portal' : 'nav:units_conference', 'faturamento')(req,res,next), action(async req => {
  const { month, storeId } = req.query;
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Mês inválido.');
  if (storeId && (typeof storeId !== 'string' || storeId.length > 100)) throw fail('Unidade inválida.');
  if (req.user.role === 'unidade' && (!req.user.storeId || (storeId && storeId !== req.user.storeId))) throw fail('Acesso à unidade negado.', 403);
  const params = [];
  let where = 'WHERE 1=1';
  if (month) { where += ' AND c.closingDate LIKE ?'; params.push(`${month}-%`); }
  if (storeId) { where += ' AND c.storeId = ?'; params.push(storeId); }
  if (req.user.role === 'unidade') { where += ' AND c.storeId = ?'; params.push(req.user.storeId); }
  const rows = await queryAll(`SELECT c.*,s.name AS storeName,s.shortName,c.submittedByName AS responsibleName,
    (SELECT COUNT(*) FROM store_closing_rectifications r WHERE r.closingId=c.id) AS rectificationCount,
    (SELECT r.reason FROM store_closing_rectifications r WHERE r.closingId=c.id ORDER BY r.createdAt DESC LIMIT 1) AS lastRectificationReason,
    ${balanceAtDateSql('c.storeId','c.closingDate',false)} AS cashBalanceBeforeDateCents
    FROM store_daily_closings c JOIN stores s ON s.id=c.storeId ${where} ORDER BY c.closingDate DESC,s.name`, params);
  return Promise.all(rows.map(async row => ({ ...row, expenses: await queryAll('SELECT id,description,amountCents,financialEntryId,movementType FROM store_daily_expenses WHERE closingId = ?', [row.id]) })));
}));

router.get('/cash-balances', requirePermission('nav:units_cash', 'faturamento'), action(async req => {
  const requestedMonth = req.query.month;
  if (requestedMonth !== undefined && (typeof requestedMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth))) throw fail('Mês inválido.');
  const endDate = requestedMonth ? (() => {
    const [year,month] = requestedMonth.split('-').map(Number);
    return `${requestedMonth}-${new Date(Date.UTC(year,month,0)).getUTCDate()}`;
  })() : businessDate();
  return queryAll(`WITH period AS (SELECT ? AS endDate) SELECT s.id AS storeId,
    ${balanceAtDateSql('s.id','period.endDate')} AS balanceCents
    FROM stores s CROSS JOIN period`, [endDate]);
}));

// Current cash position and the approved movements after each store's latest reference.
// No month filter: this screen is a live position, not a monthly report.
router.get('/cash-overview', requirePermission('nav:units_cash', 'faturamento'), action(async () => {
  const asOfDate = businessDate();
  const referenceDateSql = `(SELECT MAX(r.effectiveDate) FROM store_cash_references r WHERE r.storeId=s.id AND r.effectiveDate<=period.endDate)`;
  const balances = await queryAll(`WITH period AS (SELECT ? AS endDate)
    SELECT s.id AS storeId, ${referenceDateSql} AS referenceDate,
    COALESCE((SELECT r.amountCents FROM store_cash_references r WHERE r.storeId=s.id AND r.effectiveDate=${referenceDateSql}),0) AS referenceCents,
    ${balanceAtDateSql('s.id','period.endDate')} AS balanceCents
    FROM stores s CROSS JOIN period`, [asOfDate]);
  const rows = await queryAll(`SELECT c.id,c.storeId,c.closingDate,c.cashCents,c.submittedByName,c.memo,c.updatedAt,
    e.id AS expenseId,e.description AS expenseDescription,e.amountCents AS expenseAmountCents,e.movementType
    FROM store_daily_closings c LEFT JOIN store_daily_expenses e ON e.closingId=c.id
    WHERE c.status='aprovado' AND c.closingDate<=?
      AND c.closingDate>COALESCE((SELECT MAX(r.effectiveDate) FROM store_cash_references r
        WHERE r.storeId=c.storeId AND r.effectiveDate<=?), '')
    ORDER BY c.closingDate DESC,c.id,e.id`, [asOfDate, asOfDate]);
  const movements = new Map();
  for (const row of rows) {
    let movement = movements.get(row.id);
    if (!movement) {
      movement = { id: row.id, storeId: row.storeId, closingDate: row.closingDate,
        cashCents: row.cashCents, submittedByName: row.submittedByName, memo: row.memo,
        updatedAt: row.updatedAt, expenses: [] };
      movements.set(row.id, movement);
    }
    if (row.expenseId !== null) movement.expenses.push({ id: row.expenseId,
      description: row.expenseDescription, amountCents: row.expenseAmountCents, movementType: row.movementType });
  }
  const byStore = new Map(balances.map(balance => [balance.storeId, { ...balance, movements: [] }]));
  for (const movement of movements.values()) byStore.get(movement.storeId)?.movements.push(movement);
  const discrepancies = await queryAll(`SELECT d.*,s.name AS storeName FROM store_cash_discrepancies d
    JOIN stores s ON s.id=d.storeId WHERE d.eventDate<=? ORDER BY d.eventDate DESC,d.createdAt DESC`, [asOfDate]);
  return { asOfDate, stores: [...byStore.values()], discrepancies };
}));

router.post('/cash-discrepancies', cashAccess, action(async req => withTransaction(async () => {
  const { storeId, eventDate, source, amount, reason } = req.body || {};
  if (!validDate(eventDate) || eventDate > businessDate() || typeof storeId !== 'string' || !correctionSources.includes(source) || !correctionReason(reason)) throw fail('Informe unidade, data, meio de pagamento e justificativa (mínimo 5 caracteres).');
  const amountCents = cents(amount);
  if (!amountCents) throw fail('O valor da divergência deve ser maior que zero.');
  if (!await queryOne('SELECT id FROM stores WHERE id=?', [storeId])) throw fail('Unidade não encontrada.', 404);
  if (source === 'dinheiro') {
    const reference = await queryOne('SELECT MAX(effectiveDate) AS lastDate FROM store_cash_references WHERE storeId=? AND effectiveDate<=?', [storeId,businessDate()]);
    if (reference?.lastDate && eventDate <= reference.lastDate) throw fail('A data da diferença deve ser posterior ao saldo de referência da unidade.', 409);
  }
  const id = randomUUID();
  await execute(`INSERT INTO store_cash_discrepancies(id,storeId,eventDate,source,amountCents,reason,actorId,createdAt)
    VALUES(?,?,?,?,?,?,?,?)`, [id,storeId,eventDate,source,amountCents,reason.trim(),req.user.id,new Date().toISOString()]);
  return { id, storeId, eventDate, source, amountCents };
})));

router.get('/cash-discrepancies', cashAccess, action(async req => {
  if (req.query.storeId !== undefined && (typeof req.query.storeId !== 'string' || req.query.storeId.length > 100)) throw fail('Unidade inválida.');
  return queryAll(`SELECT d.*,s.name AS storeName FROM store_cash_discrepancies d JOIN stores s ON s.id=d.storeId
    WHERE (? IS NULL OR d.storeId=?) ORDER BY d.eventDate DESC,d.createdAt DESC LIMIT 200`, [req.query.storeId ?? null,req.query.storeId ?? null]);
}));

// Read-only reconciliation by payment source. Approved originals remain intact;
// shortages are deducted once in this projection and remain reversible.
router.get('/cash-discrepancies/summary', cashAccess, action(async req => {
  const month = req.query.month;
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail('Mês inválido.');
  const closingRows = await queryAll(`SELECT storeId,
    SUM(cashCents) AS dinheiro,SUM(pixKaisCents) AS pixKais,SUM(pixStoneCents) AS pixStone,
    SUM(pixCnpjCents) AS pixCnpj,SUM(debitCents) AS cartaoDebito,SUM(creditCents) AS cartaoCredito
    FROM store_daily_closings WHERE status='aprovado' AND closingDate LIKE ? AND closingDate<=? GROUP BY storeId`, [`${month}-%`,businessDate()]);
  const shortageRows = await queryAll(`SELECT storeId,source,SUM(amountCents) AS amountCents
    FROM store_cash_discrepancies WHERE reversedAt IS NULL AND eventDate LIKE ? AND eventDate<=? GROUP BY storeId,source`, [`${month}-%`,businessDate()]);
  const result = new Map();
  for (const row of closingRows) result.set(row.storeId, { storeId: row.storeId, registered: Object.fromEntries(correctionSources.map(source => [source,row[source] || 0])), shortages: Object.fromEntries(correctionSources.map(source => [source,0])) });
  for (const row of shortageRows) {
    if (!result.has(row.storeId)) result.set(row.storeId, { storeId: row.storeId, registered: Object.fromEntries(correctionSources.map(source => [source,0])), shortages: Object.fromEntries(correctionSources.map(source => [source,0])) });
    result.get(row.storeId).shortages[row.source] = row.amountCents;
  }
  const declared = await queryAll(`SELECT storeId,differenceSource AS source,SUM(MAX(differenceCents,0)) AS shortage,SUM(MAX(-differenceCents,0)) AS surplus
    FROM store_daily_closings WHERE status='aprovado' AND differenceCents<>0 AND closingDate LIKE ? AND closingDate<=?
    GROUP BY storeId,differenceSource`, [`${month}-%`,businessDate()]);
  for (const { storeId, source, shortage, surplus } of declared) {
    const row = result.get(storeId);
    row.registered[source] += shortage - surplus;
    row.shortages[source] += shortage;
    (row.surpluses ||= {})[source] = surplus;
  }
  return [...result.values()].map(row => ({ ...row, net: Object.fromEntries(correctionSources.map(source => [source,row.registered[source] - row.shortages[source] + (row.surpluses?.[source] || 0)])) }));
}));

router.post('/cash-discrepancies/:id/reverse', cashAccess, action(async req => withTransaction(async () => {
  if (!correctionReason(req.body?.reason)) throw fail('Justifique o estorno da divergência (mínimo 5 caracteres).');
  const entry = await queryOne('SELECT * FROM store_cash_discrepancies WHERE id=?', [req.params.id]);
  if (!entry) throw fail('Divergência não encontrada.', 404);
  if (entry.reversedAt) throw fail('Divergência já estornada.', 409);
  await execute('UPDATE store_cash_discrepancies SET reversedAt=?,reversedBy=?,reversalReason=? WHERE id=?',
    [new Date().toISOString(),req.user.id,req.body.reason.trim(),entry.id]);
  return { id: entry.id, reversed: true };
})));

router.get('/monthly-sales', requirePermission('nav:units_history', 'financeiro'), action(async () => {
  return queryAll(`SELECT s.id AS storeId,s.name AS storeName,substr(c.closingDate,1,7) AS month,
    SUM(c.salesCents) AS salesCents, SUM(COALESCE(c.salesCount,0)) AS salesCount
    FROM store_daily_closings c JOIN stores s ON s.id=c.storeId
    WHERE c.status='aprovado' GROUP BY s.id,substr(c.closingDate,1,7) ORDER BY month,s.name`);
}));

router.put('/:storeId/:date', requirePermission('units:submit', 'unidade'), action(async req => withTransaction(async () => {
  const { storeId, date } = req.params;
  if (!allowedStore(req, storeId)) throw fail('Acesso à unidade negado.', 403);
  if ((await require('../services/holidays.service').activeClosures(storeId, date)).length) throw fail('Esta data está aprovada como sem expediente. Solicite a reabertura antes de enviar o fechamento.', 409);
  if (!validDate(date)) throw fail('Data inválida.');
  if (!await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [storeId])) throw fail('Unidade não cadastrada ou inativa.', 404);
  const data = req.body || {};
  if (data.responsavelFechamento !== undefined && (typeof data.responsavelFechamento !== 'string' || data.responsavelFechamento.length > 150)) throw fail('Informe o nome do responsável pelo fechamento (até 150 caracteres).');
  const responsibleName = data.responsavelFechamento?.trim() || null;
  const existing = await queryOne('SELECT * FROM store_daily_closings WHERE storeId=? AND closingDate=?', [storeId, date]);
  if (existing?.status === 'aprovado') throw fail('Fechamento aprovado não pode ser alterado.', 409);
  if (!Array.isArray(data.despesas) || data.despesas.length > 100) throw fail('Lista de gastos inválida.');
  const expenses = data.despesas.map(item => {
    if (!item || typeof item.descricao !== 'string' || !item.descricao.trim() || item.descricao.length > 500) throw fail('Descrição do gasto inválida.');
    const movementType = item.tipo ?? 'despesa';
    if (!EXPENSE_TYPES.includes(movementType)) throw fail('Tipo de saída inválido. Selecione Despesa, Depósito, Vale funcionário ou Pagamento.');
    const amount = cents(item.valor);
    if (!amount) throw fail('O valor da saída deve ser maior que zero.');
    return { id: randomUUID(), description: item.descricao.trim(), amount, movementType };
  });
  if (data.quantidadeVendas != null && (!Number.isInteger(data.quantidadeVendas) || data.quantidadeVendas < 0)) throw fail('Quantidade de vendas inválida.');
  if (typeof data.memorando !== 'string' || data.memorando.length > 5000) throw fail('Memorando inválido.');
  const payment = data.meiosPagamento || {};
  const amounts = ['dinheiro','pixKais','pixStone','pixCnpj','cartaoDebito','cartaoCredito'].map(key => cents(payment[key] ?? 0));
  const sales = cents(data.vendaTotal);
  const difference = sales - amounts.reduce((sum, value) => sum + value, 0);
  if (difference && (!correctionSources.includes(data.differenceSource) || !correctionReason(data.differenceReason))) {
    throw fail('Informe o meio de pagamento e justifique a diferença em pelo menos cinco caracteres.');
  }
  const id = existing?.id || randomUUID(), now = new Date().toISOString();
  await execute(`INSERT INTO store_daily_closings(id,storeId,closingDate,status,salesCents,salesCount,cashCents,pixKaisCents,pixStoneCents,pixCnpjCents,debitCents,creditCents,memo,submittedBy,submittedByName,createdAt,updatedAt)
    VALUES(?,?,?,'aguardando',?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(storeId,closingDate) DO UPDATE SET status='aguardando',salesCents=excluded.salesCents,salesCount=excluded.salesCount,cashCents=excluded.cashCents,pixKaisCents=excluded.pixKaisCents,pixStoneCents=excluded.pixStoneCents,pixCnpjCents=excluded.pixCnpjCents,debitCents=excluded.debitCents,creditCents=excluded.creditCents,memo=excluded.memo,submittedBy=excluded.submittedBy,submittedByName=excluded.submittedByName,updatedAt=excluded.updatedAt,reviewNote=NULL`,
    [id,storeId,date,sales,data.quantidadeVendas ?? null,...amounts,data.memorando,req.user.id,responsibleName,now,now]);
  await execute('UPDATE store_daily_closings SET differenceCents=?,differenceSource=?,differenceReason=? WHERE id=?',
    [difference, difference ? data.differenceSource : null, difference ? data.differenceReason.trim() : null, id]);
  await execute('DELETE FROM store_daily_expenses WHERE closingId=?', [id]);
  for (const expense of expenses) await execute('INSERT INTO store_daily_expenses(id,closingId,description,amountCents,movementType) VALUES(?,?,?,?,?)', [expense.id,id,expense.description,expense.amount,expense.movementType]);
  return { id, status: 'aguardando' };
})));

router.post('/:id/rectify', correctionAccess, action(async req => withTransaction(async () => {
  const before = await queryOne('SELECT * FROM store_daily_closings WHERE id=?', [req.params.id]);
  if (!before) throw fail('Fechamento não encontrado.', 404);
  if (!['aprovado', 'aguardando'].includes(before.status)) throw fail('Apenas fechamentos aguardando conferência ou aprovados podem ser retificados.', 409);
  const { meiosPagamento, despesas, motivoAjuste, updatedAt } = req.body || {};
  if (typeof updatedAt !== 'string' || updatedAt !== before.updatedAt) throw fail('O fechamento mudou. Atualize a página antes de retificar.', 409);
  if (!correctionReason(motivoAjuste)) throw fail('Informe a justificativa da retificação (mínimo 5 caracteres).');
  if (!meiosPagamento || typeof meiosPagamento !== 'object' || !Array.isArray(despesas) || despesas.length > 100) throw fail('Valores da retificação inválidos.');
  const amounts = correctionSources.map(key => cents(meiosPagamento[key]));
  const previousExpenses = await queryAll('SELECT * FROM store_daily_expenses WHERE closingId=?', [before.id]);
  const byId = new Map(previousExpenses.map(expense => [expense.id,expense]));
  const used = new Set();
  const nextExpenses = despesas.map(item => {
    if (!item || typeof item.descricao !== 'string' || !item.descricao.trim() || item.descricao.length > 500 || !EXPENSE_TYPES.includes(item.tipo ?? 'despesa')) throw fail('Descrição ou tipo de despesa inválido.');
    const amountCents = cents(item.valor);
    if (!amountCents) throw fail('O valor de cada saída deve ser maior que zero.');
    const id = byId.has(item.id) ? item.id : randomUUID();
    if (used.has(id)) throw fail('Saída repetida na retificação.');
    used.add(id);
    return { id, description: item.descricao.trim(), amountCents, movementType: item.tipo ?? 'despesa' };
  });
  const now = new Date().toISOString();
  const auditFinancialExpense = async (entryId, description, actionName) => {
    await execute(`INSERT INTO financial_audit_logs(id,entryId,descricao,usuarioId,usuarioNome,usuarioRole,acao,observacao,timestamp,createdAt)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [randomUUID(),entryId,description,req.user.id,req.user.nome || 'Financeiro',req.user.role,
      actionName,`Retificação do fechamento ${before.id}: ${motivoAjuste.trim()}`,now,now]);
  };
  for (const expense of previousExpenses) {
    if (used.has(expense.id)) continue;
    if (expense.financialEntryId) {
      await execute("UPDATE financial_entries SET status='Cancelado',observacao=?,updatedAt=? WHERE id=?",
        [`Cancelado por retificação do fechamento ${before.id}: ${motivoAjuste.trim()}`,now,expense.financialEntryId]);
      await auditFinancialExpense(expense.financialEntryId,expense.description,'cancelado_por_retificacao');
    }
    await execute('DELETE FROM store_daily_expenses WHERE id=?', [expense.id]);
  }
  const store = await queryOne('SELECT name FROM stores WHERE id=?', [before.storeId]);
  for (const expense of nextExpenses) {
    const old = byId.get(expense.id);
    if (old) {
      await execute('UPDATE store_daily_expenses SET description=?,amountCents=?,movementType=? WHERE id=?',
        [expense.description,expense.amountCents,expense.movementType,expense.id]);
      if (old.financialEntryId) {
        await execute(`UPDATE financial_entries SET descricao=?,valor=?,valorPago=?,status=?,observacao=?,updatedAt=? WHERE id=?`,
          [expense.description,expense.amountCents/100,expense.movementType === 'despesa' ? expense.amountCents/100 : 0,
            expense.movementType === 'despesa' ? 'Pago' : 'Cancelado',`Retificado: ${motivoAjuste.trim()}`,now,old.financialEntryId]);
        await auditFinancialExpense(old.financialEntryId,expense.description,'retificado_por_financeiro');
      }
    } else {
      await execute('INSERT INTO store_daily_expenses(id,closingId,description,amountCents,movementType) VALUES(?,?,?,?,?)',
        [expense.id,before.id,expense.description,expense.amountCents,expense.movementType]);
    }
    if (expense.movementType === 'despesa' && !old?.financialEntryId) {
      const entryId = `store-expense:${expense.id}`;
      await execute(`INSERT INTO financial_entries(id,tipo,descricao,categoria,storeId,lojaNome,formaPagamento,documentoRef,dataVencimento,valor,status,dataPagamento,valorPago,observacao,createdAt,updatedAt)
        VALUES(?,'despesa',?,'OPERACIONAL',?,?,'DINHEIRO',?,?,?,'Pago',?,?,?, ?,?)`,
        [entryId,expense.description,before.storeId,store.name,`Fechamento ${before.closingDate}`,before.closingDate,expense.amountCents/100,before.closingDate,expense.amountCents/100,`Retificação do fechamento ${before.id}`,now,now]);
      await execute('UPDATE store_daily_expenses SET financialEntryId=? WHERE id=?', [entryId,expense.id]);
      await auditFinancialExpense(entryId,expense.description,'criado_por_retificacao');
    }
  }
  const originalAmounts = [before.cashCents,before.pixKaisCents,before.pixStoneCents,before.pixCnpjCents,before.debitCents,before.creditCents];
  const correctedPayments = amounts.some((value, index) => value !== originalAmounts[index]);
  const after = { ...before, salesCents: correctedPayments ? amounts.reduce((sum,val) => sum + val,0) : before.salesCents,
    cashCents: amounts[0],pixKaisCents: amounts[1],pixStoneCents: amounts[2],pixCnpjCents: amounts[3],debitCents: amounts[4],creditCents: amounts[5],
    expenses: nextExpenses };
  if (correctedPayments) {
    Object.assign(after, { differenceCents: 0, differenceSource: null, differenceReason: null });
    await execute('UPDATE store_daily_closings SET differenceCents=0,differenceSource=NULL,differenceReason=NULL WHERE id=?', [before.id]);
  }
  await execute(`UPDATE store_daily_closings SET status='aprovado',reviewedBy=COALESCE(reviewedBy,?),reviewedAt=COALESCE(reviewedAt,?),salesCents=?,cashCents=?,pixKaisCents=?,pixStoneCents=?,pixCnpjCents=?,debitCents=?,creditCents=?,updatedAt=? WHERE id=?`,
    [req.user.id,now,after.salesCents,...amounts,now,before.id]);
  await execute('INSERT INTO store_closing_rectifications(id,closingId,actorId,reason,beforeJson,afterJson,createdAt) VALUES(?,?,?,?,?,?,?)',
    [randomUUID(),before.id,req.user.id,motivoAjuste.trim(),JSON.stringify({ ...before, expenses: previousExpenses }),JSON.stringify(after),now]);
  return { id: before.id, status: 'aprovado', updatedAt: now };
})));

router.get('/:id/rectifications', correctionAccess, action(async req => {
  const closing = await queryOne('SELECT id FROM store_daily_closings WHERE id=?', [req.params.id]);
  if (!closing) throw fail('Fechamento não encontrado.', 404);
  return queryAll('SELECT id,actorId,reason,beforeJson,afterJson,createdAt FROM store_closing_rectifications WHERE closingId=? ORDER BY createdAt DESC', [closing.id]);
}));

router.post('/:id/review', requirePermission('nav:units_conference', 'faturamento'), action(async req => withTransaction(async () => {
  const closing = await queryOne('SELECT c.*,s.name AS storeName FROM store_daily_closings c JOIN stores s ON s.id=c.storeId WHERE c.id=?', [req.params.id]);
  if (!closing) throw fail('Fechamento não encontrado.', 404);
  if (closing.status === 'aprovado') throw fail('Fechamento já aprovado.', 409);
  const { decision, note } = req.body || {};
  if (!['aprovado','devolvido'].includes(decision) || typeof note !== 'string' || note.length > 2000 || (decision === 'devolvido' && !note.trim())) throw fail('Conferência inválida.');
  const now = new Date().toISOString();
  await execute('UPDATE store_daily_closings SET status=?,reviewNote=?,reviewedBy=?,reviewedAt=?,updatedAt=? WHERE id=?', [decision,note.trim(),req.user.id,now,now,closing.id]);
  if (decision === 'aprovado') {
    const expenses = await queryAll('SELECT * FROM store_daily_expenses WHERE closingId=?', [closing.id]);
    for (const expense of expenses) {
      if (expense.movementType !== 'despesa') continue;
      const entryId = `store-expense:${expense.id}`;
      await execute(`INSERT INTO financial_entries(id,tipo,descricao,categoria,storeId,lojaNome,formaPagamento,documentoRef,dataVencimento,valor,status,dataPagamento,valorPago,observacao,createdAt,updatedAt)
        VALUES(?,'despesa',?,'OPERACIONAL',?,?,'DINHEIRO',?,?,?,'Pago',?,?,?, ?,?)`,
        [entryId,expense.description,closing.storeId,closing.storeName,`Fechamento ${closing.closingDate}`,closing.closingDate,expense.amountCents/100,closing.closingDate,expense.amountCents/100,`Gasto do caixa da unidade; fechamento ${closing.id}`,now,now]);
      await execute('UPDATE store_daily_expenses SET financialEntryId=? WHERE id=?', [entryId,expense.id]);
      await execute(`INSERT INTO financial_audit_logs(id,entryId,descricao,usuarioId,usuarioNome,usuarioRole,acao,observacao,timestamp,createdAt)
        VALUES(?,?,?,?,?,?,?,?,?,?)`, [randomUUID(),entryId,expense.description,req.user.id,req.user.nome || 'Financeiro',req.user.role,
        'criado_por_fechamento',`Despesa paga do fechamento ${closing.id}`,now,now]);
    }
  }
  return { id: closing.id, status: decision };
})));
module.exports = router;
