const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');

const router = Router();
router.use(authMiddleware);
const problem = (message, status = 400) => Object.assign(new Error(message), { status });
const isManager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role !== 'unidade' && user.permissions?.['franchise:checklists:manage'] !== false && user.role === 'diretoria');
const manager = (req, res, next) => isManager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para gerenciar checklists.' });
const access = (req, res, next) => isManager(req.user) ||
  (req.user.storeId && req.user.permissions?.['nav:franchise_checklists'] !== false) ? next() :
  res.status(403).json({ error: 'Acesso ao checklist indisponível.' });
const action = work => async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await work(req));
  } catch (error) {
    if (!error.status) console.error('[checklists da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o checklist.' });
  }
};
const text = (value, max) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw problem(`Informe um texto de 1 a ${max} caracteres.`);
  return value.trim();
};
const validId = id => {
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) throw problem('Identificador inválido.');
  return id;
};

router.get('/templates', access, action(async () => {
  const rows = await queryAll('SELECT * FROM franchise_checklist_templates WHERE active=1 ORDER BY createdAt DESC LIMIT 200');
  return rows.map(({ questionsJson, ...row }) => ({ ...row, questions: JSON.parse(questionsJson) }));
}));

router.post('/templates', manager, action(async req => {
  const { title, category, description = '', questions } = req.body || {};
  if (!Array.isArray(questions) || !questions.length || questions.length > 100) throw problem('Informe de 1 a 100 perguntas.');
  const parsed = questions.map(question => text(question, 300));
  if (new Set(parsed).size !== parsed.length) throw problem('Perguntas repetidas.');
  if (typeof description !== 'string' || description.length > 2000) throw problem('Descrição inválida.');
  const id = randomUUID();
  await execute('INSERT INTO franchise_checklist_templates(id,title,category,description,questionsJson,createdBy,createdAt) VALUES(?,?,?,?,?,?,?)',
    [id, text(title, 160), text(category, 100), description.trim(), JSON.stringify(parsed), req.user.id, new Date().toISOString()]);
  return { id };
}));

router.get('/runs', access, action(async req => {
  const limited = isManager(req.user) ? '' : 'WHERE r.storeId=?';
  const rows = await queryAll(`SELECT r.*,t.title,t.category,t.questionsJson,s.name AS storeName
    FROM franchise_checklist_runs r JOIN franchise_checklist_templates t ON t.id=r.templateId
    JOIN stores s ON s.id=r.storeId ${limited} ORDER BY r.scheduledAt DESC LIMIT 200`, limited ? [req.user.storeId] : []);
  return rows.map(({ questionsJson, answersJson, ...row }) => ({ ...row, questions: JSON.parse(questionsJson), answers: answersJson ? JSON.parse(answersJson) : null }));
}));

router.post('/runs', manager, action(async req => {
  const { templateId, storeId, scheduledAt } = req.body || {};
  validId(templateId);
  if (typeof storeId !== 'string' || storeId.length > 100) throw problem('Selecione a unidade.');
  if (typeof scheduledAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(scheduledAt) ||
    Number.isNaN(Date.parse(`${scheduledAt}T12:00:00Z`)) || new Date(`${scheduledAt}T12:00:00Z`).toISOString().slice(0, 10) !== scheduledAt) throw problem('Data inválida.');
  return withTransaction(async () => {
    const template = await queryOne('SELECT id FROM franchise_checklist_templates WHERE id=? AND active=1', [templateId]);
    const store = await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [storeId]);
    if (!template || !store) throw problem('Modelo ou unidade indisponível.');
    const id = randomUUID();
    await execute('INSERT INTO franchise_checklist_runs(id,templateId,storeId,scheduledAt,status,assignedBy,createdAt) VALUES(?,?,?,?,?,?,?)',
      [id, templateId, storeId, scheduledAt, 'scheduled', req.user.id, new Date().toISOString()]);
    return { id };
  });
}));

const visibleRun = async (user, id) => {
  const row = await queryOne(`SELECT r.*,t.questionsJson FROM franchise_checklist_runs r
    JOIN franchise_checklist_templates t ON t.id=r.templateId WHERE r.id=?`, [validId(id)]);
  if (!row || (!isManager(user) && row.storeId !== user.storeId)) throw problem('Checklist não encontrado.', 404);
  return row;
};

router.post('/runs/:id/start', access, action(req => withTransaction(async () => {
  const run = await visibleRun(req.user, req.params.id);
  if (run.status !== 'scheduled') throw problem('Esta vistoria já foi iniciada.', 409);
  await execute("UPDATE franchise_checklist_runs SET status='in_progress' WHERE id=?", [run.id]);
  return { id: run.id, status: 'in_progress' };
})));

router.post('/runs/:id/submit', access, action(req => withTransaction(async () => {
  const run = await visibleRun(req.user, req.params.id);
  if (run.status !== 'in_progress') throw problem('Inicie a vistoria antes de enviar.', 409);
  const questions = JSON.parse(run.questionsJson);
  const answers = req.body?.answers;
  if (!Array.isArray(answers) || answers.length !== questions.length || answers.some(answer =>
    !answer || !['yes', 'no', 'na'].includes(answer.result) || typeof answer.comment !== 'string' || answer.comment.length > 2000)) {
    throw problem('Responda todas as perguntas com Sim, Não ou Não se aplica.');
  }
  await execute("UPDATE franchise_checklist_runs SET status='validation',answersJson=?,submittedBy=?,submittedAt=? WHERE id=?",
    [JSON.stringify(answers.map(answer => ({ result: answer.result, comment: answer.comment.trim() }))), req.user.id, new Date().toISOString(), run.id]);
  return { id: run.id, status: 'validation' };
})));

router.post('/runs/:id/validate', manager, action(req => withTransaction(async () => {
  const run = await visibleRun(req.user, req.params.id);
  if (run.status !== 'validation') throw problem('A vistoria ainda não está em validação.', 409);
  await execute("UPDATE franchise_checklist_runs SET status='completed',validatedBy=?,validatedAt=? WHERE id=?",
    [req.user.id, new Date().toISOString(), run.id]);
  return { id: run.id, status: 'completed' };
})));

module.exports = router;
