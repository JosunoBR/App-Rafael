const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router(); router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.['nav:franchise_agenda'] !== false);
const permitted = user => manager(user) || (user.storeId && user.permissions?.['nav:franchise_agenda'] !== false);
const access = (req, res, next) => permitted(req.user) ? next() : res.status(403).json({ error: 'Sem acesso à agenda.' });
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para editar a agenda.' });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[agenda da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o evento.' });
  }
};
const short = (value, max, required = false) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw fail('Texto inválido.');
  return value.trim();
};
const when = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || Number.isNaN(Date.parse(value))) throw fail('Data e horário inválidos.');
  return value;
};

router.get('/', access, action(req => queryAll(`SELECT e.*,s.name AS storeName FROM franchise_agenda_events e
  LEFT JOIN stores s ON s.id=e.storeId ${manager(req.user) ? '' : 'WHERE e.storeId=?'}
  ORDER BY e.startsAt DESC LIMIT 300`, manager(req.user) ? [] : [req.user.storeId])));

router.post('/', manage, action(req => withTransaction(async () => {
  const { title, storeId = null, startsAt, endsAt, participants = '', agenda = '' } = req.body || {};
  const start = when(startsAt); const end = when(endsAt);
  if (end <= start) throw fail('O término deve ser posterior ao início.');
  if (storeId !== null && (typeof storeId !== 'string' || !await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [storeId]))) throw fail('Unidade inválida.');
  const id = randomUUID(); const now = new Date().toISOString();
  await execute('INSERT INTO franchise_agenda_events(id,title,storeId,startsAt,endsAt,participants,agenda,status,createdBy,updatedBy,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    [id, short(title, 160, true), storeId, start, end, short(participants, 2000), short(agenda, 5000), 'scheduled', req.user.id, req.user.id, now, now]);
  return { id, status: 'scheduled' };
})));

router.post('/:id/close', manage, action(req => withTransaction(async () => {
  const id = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) throw fail('Evento inválido.');
  const record = await queryOne('SELECT status FROM franchise_agenda_events WHERE id=?', [id]);
  if (!record) throw fail('Evento não encontrado.', 404);
  if (record.status !== 'scheduled') throw fail('Evento já encerrado.', 409);
  const status = req.body?.status;
  if (!['completed', 'cancelled'].includes(status)) throw fail('Status inválido.');
  const minutes = short(req.body?.minutes ?? '', 10000, status === 'completed');
  await execute('UPDATE franchise_agenda_events SET status=?,minutes=?,updatedBy=?,updatedAt=? WHERE id=?',
    [status, minutes, req.user.id, new Date().toISOString(), id]);
  return { id, status };
})));

module.exports = router;
