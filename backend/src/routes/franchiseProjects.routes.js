const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router(); router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.['nav:franchise_implementation'] !== false);
const allowed = user => manager(user) || (user.storeId && user.permissions?.['nav:franchise_implementation'] !== false);
const access = (req, res, next) => allowed(req.user) ? next() : res.status(403).json({ error: 'Sem acesso a implantações.' });
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para gerenciar implantações.' });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[implantação da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar a implantação.' });
  }
};
const text = (value, max, required = true) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw fail('Texto inválido.');
  return value.trim();
};
const id = value => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw fail('Identificador inválido.');
  return value;
};
const projectFor = async (user, projectId) => {
  const project = await queryOne('SELECT * FROM franchise_projects WHERE id=?', [id(projectId)]);
  if (!project || (!manager(user) && project.storeId !== user.storeId)) throw fail('Projeto não encontrado.', 404);
  return project;
};

router.get('/', access, action(async req => {
  const scoped = !manager(req.user);
  const projects = await queryAll(`SELECT p.*,s.name AS storeName FROM franchise_projects p JOIN stores s ON s.id=p.storeId
    ${scoped ? 'WHERE p.storeId=?' : ''} ORDER BY p.createdAt DESC LIMIT 200`, scoped ? [req.user.storeId] : []);
  if (!projects.length) return [];
  const tasks = await queryAll('SELECT * FROM franchise_project_tasks ORDER BY createdAt');
  return projects.map(project => ({ ...project, tasks: tasks.filter(task => task.projectId === project.id)
    .filter(task => manager(req.user) || !task.assignedTo || task.assignedTo === req.user.id) }));
}));

router.post('/', manage, action(req => withTransaction(async () => {
  const { name, description = '', storeId } = req.body || {};
  if (typeof storeId !== 'string' || !await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [storeId])) throw fail('Unidade inválida.');
  const projectId = randomUUID();
  await execute('INSERT INTO franchise_projects(id,name,storeId,description,status,createdBy,createdAt) VALUES(?,?,?,?,?,?,?)',
    [projectId, text(name, 160), storeId, text(description, 5000, false), 'active', req.user.id, new Date().toISOString()]);
  return { id: projectId, status: 'active' };
})));

router.post('/:id/tasks', manage, action(req => withTransaction(async () => {
  const project = await projectFor(req.user, req.params.id);
  if (project.status !== 'active') throw fail('Projeto concluído não aceita tarefas.', 409);
  const { title, dueDate = null, assignedTo = null } = req.body || {};
  if (dueDate !== null && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
    Number.isNaN(Date.parse(`${dueDate}T12:00:00Z`)) || new Date(`${dueDate}T12:00:00Z`).toISOString().slice(0, 10) !== dueDate)) throw fail('Prazo inválido.');
  if (assignedTo !== null) {
    const assignee = await queryOne('SELECT id FROM users WHERE id=? AND storeId=? AND ativo=1', [assignedTo, project.storeId]);
    if (!assignee) throw fail('Responsável não pertence à unidade.');
  }
  const taskId = randomUUID();
  await execute('INSERT INTO franchise_project_tasks(id,projectId,title,dueDate,status,assignedTo,createdAt) VALUES(?,?,?,?,?,?,?)',
    [taskId, project.id, text(title, 200), dueDate, 'open', assignedTo, new Date().toISOString()]);
  return { id: taskId, status: 'open' };
})));

router.post('/:id/tasks/:taskId/submit', access, action(req => withTransaction(async () => {
  const project = await projectFor(req.user, req.params.id);
  const task = await queryOne('SELECT * FROM franchise_project_tasks WHERE id=? AND projectId=?', [id(req.params.taskId), project.id]);
  if (!task || (!manager(req.user) && task.assignedTo && task.assignedTo !== req.user.id)) throw fail('Tarefa não encontrada.', 404);
  if (project.status !== 'active' || task.status !== 'open') throw fail('Tarefa não está aberta.', 409);
  await execute("UPDATE franchise_project_tasks SET status='submitted',completionNote=?,submittedBy=?,submittedAt=? WHERE id=?",
    [text(req.body?.note, 5000), req.user.id, new Date().toISOString(), task.id]);
  return { id: task.id, status: 'submitted' };
})));

router.post('/:id/tasks/:taskId/approve', manage, action(req => withTransaction(async () => {
  const project = await projectFor(req.user, req.params.id);
  const task = await queryOne('SELECT id,status FROM franchise_project_tasks WHERE id=? AND projectId=?', [id(req.params.taskId), project.id]);
  if (!task) throw fail('Tarefa não encontrada.', 404);
  if (project.status !== 'active' || task.status !== 'submitted') throw fail('Tarefa não está aguardando aprovação.', 409);
  await execute("UPDATE franchise_project_tasks SET status='approved',approvedBy=?,approvedAt=? WHERE id=?", [req.user.id, new Date().toISOString(), task.id]);
  return { id: task.id, status: 'approved' };
})));

router.post('/:id/complete', manage, action(req => withTransaction(async () => {
  const project = await projectFor(req.user, req.params.id);
  if (project.status !== 'active') throw fail('Projeto já concluído.', 409);
  const tasks = await queryAll('SELECT status FROM franchise_project_tasks WHERE projectId=?', [project.id]);
  if (!tasks.length || tasks.some(task => task.status !== 'approved')) throw fail('Aprove todas as tarefas antes de concluir.', 409);
  await execute("UPDATE franchise_projects SET status='completed',completedAt=? WHERE id=?", [new Date().toISOString(), project.id]);
  return { id: project.id, status: 'completed' };
})));

module.exports = router;
