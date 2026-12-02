const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router(); router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.['nav:franchise_lgpd'] !== false);
const access = (req, res, next) => manager(req.user) ||
  (req.user.storeId && req.user.permissions?.['nav:franchise_lgpd'] !== false) ? next() :
  res.status(403).json({ error: 'Sem acesso aos termos.' });
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para publicar termos.' });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[termos da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o termo.' });
  }
};
const text = (value, max, required = true) => {
  if (typeof value !== 'string' || value.length > max || required && !value.trim()) throw fail('Texto inválido.');
  return value.trim();
};
const termId = id => {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw fail('Termo inválido.');
  return id;
};
const visible = async (user, id) => {
  const term = await queryOne('SELECT * FROM franchise_terms WHERE id=?', [termId(id)]);
  const receipt = term && !manager(user) ? await queryOne('SELECT revokedAt FROM franchise_term_receipts WHERE termId=? AND userId=?', [term.id, user.id]) : null;
  const targeted = term && (!JSON.parse(term.storeIdsJson).length || JSON.parse(term.storeIdsJson).includes(user.storeId));
  if (!term || (!manager(user) && !(term.status === 'active' && targeted) && !(term.kind === 'consent' && receipt))) throw fail('Termo não encontrado.', 404);
  return term;
};

router.get('/', access, action(async req => {
  const rows = await queryAll(`SELECT * FROM franchise_terms ${manager(req.user) ? '' : `WHERE status='active' OR
    (kind='consent' AND EXISTS (SELECT 1 FROM franchise_term_receipts r WHERE r.termId=franchise_terms.id AND r.userId=? AND r.revokedAt IS NULL))`} ORDER BY code,version DESC LIMIT 200`,
    manager(req.user) ? [] : [req.user.id]);
  const receipts = req.user.storeId ? await queryAll('SELECT termId,acceptedAt,revokedAt FROM franchise_term_receipts WHERE userId=?', [req.user.id]) : [];
  return rows.map(({ storeIdsJson, ...term }) => ({ ...term, storeIds: JSON.parse(storeIdsJson),
    acceptedAt: receipts.find(receipt => receipt.termId === term.id)?.acceptedAt ?? null,
    revokedAt: receipts.find(receipt => receipt.termId === term.id)?.revokedAt ?? null,
  })).filter(term => manager(req.user) || !term.storeIds.length || term.storeIds.includes(req.user.storeId) ||
    term.kind === 'consent' && term.acceptedAt && !term.revokedAt);
}));

router.post('/', manage, action(req => withTransaction(async () => {
  const { code, title, body, purpose = '', kind, storeIds = [] } = req.body || {};
  const normalizedCode = text(code, 60).toLowerCase();
  if (!/^[a-z0-9_-]{2,60}$/.test(normalizedCode)) throw fail('Código deve conter letras, números, _ ou -.');
  if (!['acknowledgment', 'consent'].includes(kind)) throw fail('Escolha ciência ou consentimento.');
  const validatedPurpose = text(purpose, 1000, kind === 'consent');
  if (!Array.isArray(storeIds) || storeIds.length > 200 || storeIds.some(item => typeof item !== 'string') || new Set(storeIds).size !== storeIds.length) throw fail('Unidades inválidas.');
  if (storeIds.length) {
    const active = new Set((await queryAll('SELECT id FROM stores WHERE active=1')).map(store => store.id));
    if (storeIds.some(storeId => !active.has(storeId))) throw fail('Unidade inexistente ou inativa.');
  }
  const previous = await queryOne('SELECT MAX(version) AS version FROM franchise_terms WHERE code=?', [normalizedCode]);
  const version = (previous?.version || 0) + 1;
  const id = randomUUID(); const now = new Date().toISOString();
  await execute("UPDATE franchise_terms SET status='superseded' WHERE code=? AND status='active'", [normalizedCode]);
  await execute('INSERT INTO franchise_terms(id,code,version,title,body,purpose,kind,storeIdsJson,status,createdBy,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    [id, normalizedCode, version, text(title, 160), text(body, 20000), validatedPurpose, kind, JSON.stringify(storeIds), 'active', req.user.id, now]);
  await execute('INSERT INTO franchise_term_audit(id,termId,actorId,action,occurredAt) VALUES(?,?,?,?,?)',
    [randomUUID(), id, req.user.id, 'published', now]);
  return { id, code: normalizedCode, version };
})));

router.post('/:id/accept', access, action(req => withTransaction(async () => {
  if (!req.user.storeId) throw fail('Usuário sem unidade vinculada.', 403);
  const term = await visible(req.user, req.params.id);
  if (term.status !== 'active') throw fail('Apenas a versão atual pode ser registrada.', 409);
  if (req.body?.confirmed !== true) throw fail('Confirme a leitura do termo e sua decisão.');
  const existing = await queryOne('SELECT acceptedAt,revokedAt FROM franchise_term_receipts WHERE termId=? AND userId=?', [term.id, req.user.id]);
  if (existing && !existing.revokedAt) throw fail('Termo já registrado.', 409);
  if (existing && term.kind !== 'consent') throw fail('Ciência já registrada.', 409);
  const now = new Date().toISOString();
  if (existing) await execute('UPDATE franchise_term_receipts SET acceptedAt=?,revokedAt=NULL WHERE termId=? AND userId=?', [now, term.id, req.user.id]);
  else await execute('INSERT INTO franchise_term_receipts(termId,userId,storeId,acceptedAt) VALUES(?,?,?,?)', [term.id, req.user.id, req.user.storeId, now]);
  await execute('INSERT INTO franchise_term_audit(id,termId,actorId,action,occurredAt) VALUES(?,?,?,?,?)',
    [randomUUID(), term.id, req.user.id, term.kind === 'consent' ? 'consented' : 'acknowledged', now]);
  return { id: term.id, acceptedAt: now };
})));

router.post('/:id/revoke', access, action(req => withTransaction(async () => {
  if (!req.user.storeId) throw fail('Usuário sem unidade vinculada.', 403);
  const term = await visible(req.user, req.params.id);
  if (term.kind !== 'consent') throw fail('Este registro é de ciência, não de consentimento.', 409);
  const current = await queryOne('SELECT revokedAt FROM franchise_term_receipts WHERE termId=? AND userId=?', [term.id, req.user.id]);
  if (!current || current.revokedAt) throw fail('Não existe consentimento ativo.', 409);
  const now = new Date().toISOString();
  await execute('UPDATE franchise_term_receipts SET revokedAt=? WHERE termId=? AND userId=?', [now, term.id, req.user.id]);
  await execute('INSERT INTO franchise_term_audit(id,termId,actorId,action,occurredAt) VALUES(?,?,?,?,?)',
    [randomUUID(), term.id, req.user.id, 'revoked', now]);
  return { id: term.id, revokedAt: now };
})));

router.get('/:id/audit', manage, action(async req => {
  await visible(req.user, req.params.id);
  return queryAll('SELECT action,actorId,occurredAt FROM franchise_term_audit WHERE termId=? ORDER BY occurredAt', [req.params.id]);
}));

module.exports = router;
