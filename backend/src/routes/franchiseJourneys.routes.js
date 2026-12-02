const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router(); router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.['nav:franchise_journey'] !== false);
const access = (req, res, next) => manager(req.user) ||
  (req.user.storeId && req.user.permissions?.['nav:franchise_journey'] !== false) ? next() :
  res.status(403).json({ error: 'Sem acesso às jornadas.' });
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para criar jornadas.' });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[jornadas da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar a jornada.' });
  }
};
const text = (value, max, required = true) => {
  if (typeof value !== 'string' || value.length > max || required && !value.trim()) throw fail('Campo de texto inválido.');
  return value.trim();
};
const uuid = value => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw fail('Identificador inválido.');
  return value;
};
const journeyFor = async (user, journeyId) => {
  const journey = await queryOne('SELECT * FROM franchise_journeys WHERE id=?', [uuid(journeyId)]);
  if (!journey || (!manager(user) && journey.storeId !== user.storeId)) throw fail('Jornada não encontrada.', 404);
  return journey;
};

router.get('/', access, action(async req => {
  const scoped = !manager(req.user);
  const journeys = await queryAll(`SELECT j.*,s.name AS storeName FROM franchise_journeys j JOIN stores s ON s.id=j.storeId
    ${scoped ? 'WHERE j.storeId=? AND (j.responsibleId IS NULL OR j.responsibleId=?)' : ''} ORDER BY j.createdAt DESC LIMIT 200`,
    scoped ? [req.user.storeId, req.user.id] : []);
  const activities = await queryAll('SELECT * FROM franchise_journey_activities ORDER BY createdAt');
  const audit = await queryAll('SELECT journeyId,activityId,action,actorId,occurredAt FROM franchise_journey_audit ORDER BY occurredAt');
  return journeys.map(({ tagsJson, ...journey }) => ({ ...journey, tags: JSON.parse(tagsJson),
    activities: activities.filter(item => item.journeyId === journey.id),
    trail: audit.filter(item => item.journeyId === journey.id),
  }));
}));

router.post('/', manage, action(req => withTransaction(async () => {
  const { title, storeId, responsibleId = null, tags = [], activities } = req.body || {};
  if (typeof storeId !== 'string' || !await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [storeId])) throw fail('Unidade inválida.');
  if (responsibleId !== null && !await queryOne('SELECT id FROM users WHERE id=? AND storeId=? AND ativo=1', [responsibleId, storeId])) throw fail('Responsável inválido para esta unidade.');
  if (!Array.isArray(tags) || tags.length > 10 || tags.some(tag => typeof tag !== 'string')) throw fail('Etiquetas inválidas.');
  const parsedTags = tags.map(tag => text(tag, 50));
  if (!Array.isArray(activities) || !activities.length || activities.length > 100) throw fail('Cadastre de 1 a 100 atividades.');
  const parsedActivities = activities.map(activity => {
    if (!activity || typeof activity !== 'object') throw fail('Atividade inválida.');
    const dueDate = activity.dueDate || null;
    if (dueDate && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      Number.isNaN(Date.parse(`${dueDate}T12:00:00Z`)) || new Date(`${dueDate}T12:00:00Z`).toISOString().slice(0, 10) !== dueDate)) throw fail('Prazo inválido.');
    return { title: text(activity.title, 200), dueDate };
  });
  const journeyId = randomUUID(); const now = new Date().toISOString();
  await execute('INSERT INTO franchise_journeys(id,title,storeId,responsibleId,tagsJson,status,createdBy,createdAt) VALUES(?,?,?,?,?,?,?,?)',
    [journeyId, text(title, 160), storeId, responsibleId, JSON.stringify(parsedTags), 'active', req.user.id, now]);
  for (const item of parsedActivities) await execute('INSERT INTO franchise_journey_activities(id,journeyId,title,dueDate,status,createdAt) VALUES(?,?,?,?,?,?)',
    [randomUUID(), journeyId, item.title, item.dueDate, 'open', now]);
  await execute('INSERT INTO franchise_journey_audit(id,journeyId,action,actorId,occurredAt) VALUES(?,?,?,?,?)',
    [randomUUID(), journeyId, 'created', req.user.id, now]);
  return { id: journeyId };
})));

router.post('/:id/activities/:activityId/done', access, action(req => withTransaction(async () => {
  const journey = await journeyFor(req.user, req.params.id);
  if (!manager(req.user) && journey.responsibleId && journey.responsibleId !== req.user.id) throw fail('Jornada não encontrada.', 404);
  const activity = await queryOne('SELECT id,status FROM franchise_journey_activities WHERE id=? AND journeyId=?', [uuid(req.params.activityId), journey.id]);
  if (!activity) throw fail('Atividade não encontrada.', 404);
  if (journey.status !== 'active' || activity.status !== 'open') throw fail('Atividade já concluída.', 409);
  const note = text(req.body?.note ?? '', 5000, false);
  const now = new Date().toISOString();
  await execute("UPDATE franchise_journey_activities SET status='done',note=?,completedBy=?,completedAt=? WHERE id=?",
    [note, req.user.id, now, activity.id]);
  await execute('INSERT INTO franchise_journey_audit(id,journeyId,activityId,action,actorId,occurredAt) VALUES(?,?,?,?,?,?)',
    [randomUUID(), journey.id, activity.id, 'activity_done', req.user.id, now]);
  return { id: activity.id, status: 'done' };
})));

router.post('/:id/complete', manage, action(req => withTransaction(async () => {
  const journey = await journeyFor(req.user, req.params.id);
  if (journey.status !== 'active') throw fail('Jornada já concluída.', 409);
  const activities = await queryAll('SELECT status FROM franchise_journey_activities WHERE journeyId=?', [journey.id]);
  if (!activities.length || activities.some(item => item.status !== 'done')) throw fail('Conclua todas as atividades antes de encerrar.', 409);
  const now = new Date().toISOString();
  await execute("UPDATE franchise_journeys SET status='completed',completedAt=? WHERE id=?", [now, journey.id]);
  await execute('INSERT INTO franchise_journey_audit(id,journeyId,action,actorId,occurredAt) VALUES(?,?,?,?,?)',
    [randomUUID(), journey.id, 'completed', req.user.id, now]);
  return { id: journey.id, status: 'completed' };
})));

module.exports = router;
