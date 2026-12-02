const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-cash-current-'));
process.env.DB_DIR = temp;
process.env.DB_FILENAME = 'cash-current-test.db';
const database = require('../src/config/database');
const config = require('../src/config/environment');
const routes = require('../src/routes/storeClosings.routes');

async function main() {
  await database.getDatabase();
  const now = new Date().toISOString();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const future = new Date(`${today}T12:00:00Z`);
  future.setUTCDate(future.getUTCDate() + 1);
  const futureDate = future.toISOString().slice(0, 10);
  const storeId = 'cash_current_test';
  await database.execute('INSERT INTO stores(id,name,shortName,cluster,defaultWeight,active) VALUES(?,?,?,?,?,1)',
    [storeId, 'Loja teste caixa atual', 'Teste', 'A', 1]);
  for (const [id, role, linkedStore] of [['cash_manager', 'diretoria', null], ['cash_store', 'unidade', storeId]]) {
    await database.execute(`INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, [id, id, `${id}@example.test`, 'test-only', role, 1, linkedStore, '{}', now, now]);
  }
  await database.execute(`INSERT INTO store_cash_references(storeId,effectiveDate,amountCents,source,recordedAt)
    VALUES(?,?,?,?,?)`, [storeId, '2026-11-30', 30000000, 'Teste isolado', now]);
  for (const [id, date, status, cash] of [
    ['cash_dec_01', '2026-12-01', 'aguardando', 1000000],
    ['cash_today', today, 'aguardando', 500000],
    ['cash_future', futureDate, 'aprovado', 900000],
  ]) {
    // The test date may be 01/12 when this is run later in another environment.
    if (id === 'cash_today' && date === '2026-12-01') continue;
    await database.execute(`INSERT INTO store_daily_closings(id,storeId,closingDate,status,salesCents,cashCents,createdAt,updatedAt)
      VALUES(?,?,?,?,?,?,?,?)`, [id, storeId, date, status, cash, cash, now, now]);
  }
  await database.execute(`INSERT INTO store_daily_expenses(id,closingId,description,amountCents,movementType)
    VALUES(?,?,?,?,?)`, ['cash_expense', 'cash_dec_01', 'Despesa fictícia', 200000, 'despesa']);

  const app = express();
  app.use(express.json());
  app.use('/api/store-closings', routes);
  const server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/store-closings`;
    const call = (route, user, method = 'GET', body) => fetch(`${url}${route}`, {
      method, headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '5m' })}`,
        'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assert.equal((await call('/cash-overview', 'cash_store')).status, 403);
    const before = await (await call('/cash-overview', 'cash_manager')).json();
    const storeBefore = before.stores.find(store => store.storeId === storeId);
    assert.equal(before.asOfDate, today);
    assert.equal(storeBefore.referenceCents, 30000000);
    assert.equal(storeBefore.balanceCents, 30000000);
    assert.equal(storeBefore.movements.length, 0);

    assert.equal((await call('/cash_dec_01/review', 'cash_manager', 'POST', { decision: 'aprovado', note: '' })).status, 200);
    const after = await (await call('/cash-overview', 'cash_manager')).json();
    const storeAfter = after.stores.find(store => store.storeId === storeId);
    assert.equal(storeAfter.balanceCents, 30800000);
    assert.equal(storeAfter.movements.length, 1);
    assert.equal(storeAfter.movements[0].closingDate, '2026-12-01');
    assert.equal(storeAfter.movements[0].expenses[0].amountCents, 200000);
    assert.equal((await (await call('/cash-balances', 'cash_manager')).json()).find(store => store.storeId === storeId).balanceCents, 30800000);
    assert.equal((await (await call('/cash-balances?month=2026-11', 'cash_manager')).json()).find(store => store.storeId === storeId).balanceCents, 30000000);
    console.log('Caixa atual: aprovação em dezembro soma R$ 8.000 à referência de novembro; pendentes e data futura não entram.');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200));
  database.flushDatabaseToDisk();
  const resolved = path.resolve(temp);
  if (path.dirname(resolved) === fs.realpathSync(os.tmpdir()) && path.basename(resolved).startsWith('mega12-cash-current-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
