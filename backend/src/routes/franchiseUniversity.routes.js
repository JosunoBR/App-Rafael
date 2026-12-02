const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router(); router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.['nav:franchise_university'] !== false);
const access = (req, res, next) => manager(req.user) ||
  (req.user.storeId && req.user.permissions?.['nav:franchise_university'] !== false) ? next() :
  res.status(403).json({ error: 'Sem acesso aos treinamentos.' });
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para criar cursos.' });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[universidade da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o treinamento.' });
  }
};
const value = (input, max, required = true) => {
  if (typeof input !== 'string' || input.length > max || (required && !input.trim())) throw fail('Campo de texto inválido.');
  return input.trim();
};
const uuid = input => {
  if (typeof input !== 'string' || !/^[0-9a-f-]{36}$/i.test(input)) throw fail('Identificador inválido.');
  return input;
};
const parse = row => ({ ...row, storeIds: JSON.parse(row.storeIdsJson), lessons: JSON.parse(row.lessonsJson) });

router.get('/courses', access, action(async req => {
  const rows = await queryAll('SELECT * FROM franchise_courses WHERE active=1 ORDER BY createdAt DESC LIMIT 200');
  const scoped = manager(req.user) ? rows.map(parse) : rows.map(parse).filter(course =>
    course.availableAt <= new Date().toISOString().slice(0, 10) && (!course.storeIds.length || course.storeIds.includes(req.user.storeId)));
  const progress = manager(req.user) ? [] : await queryAll('SELECT courseId,lessonId,completedAt FROM franchise_lesson_progress WHERE userId=?', [req.user.id]);
  return scoped.map(({ storeIdsJson, lessonsJson, ...course }) => ({ ...course,
    completedLessonIds: progress.filter(item => item.courseId === course.id).map(item => item.lessonId) }));
}));

router.post('/courses', manage, action(req => withTransaction(async () => {
  const { title, description = '', availableAt, durationMinutes, storeIds, lessons } = req.body || {};
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 0 || durationMinutes > 100000) throw fail('Duração inválida.');
  if (typeof availableAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(availableAt) ||
    Number.isNaN(Date.parse(`${availableAt}T12:00:00Z`)) || new Date(`${availableAt}T12:00:00Z`).toISOString().slice(0, 10) !== availableAt) throw fail('Data de disponibilidade inválida.');
  if (!Array.isArray(storeIds) || storeIds.length > 200 || storeIds.some(item => typeof item !== 'string') || new Set(storeIds).size !== storeIds.length) throw fail('Lista de unidades inválida.');
  if (storeIds.length) {
    const active = new Set((await queryAll('SELECT id FROM stores WHERE active=1')).map(store => store.id));
    if (storeIds.some(storeId => !active.has(storeId))) throw fail('Unidade inexistente ou inativa.');
  }
  if (!Array.isArray(lessons) || !lessons.length || lessons.length > 50) throw fail('Cadastre de 1 a 50 aulas.');
  const units = lessons.map((lesson, index) => {
    if (!lesson || typeof lesson !== 'object' || Array.isArray(lesson)) throw fail('Aula inválida.');
    const videoUrl = value(lesson.videoUrl ?? '', 2000, false);
    if (videoUrl && (!/^https:\/\//i.test(videoUrl) || !URL.canParse(videoUrl))) throw fail('Use um endereço HTTPS válido para o vídeo.');
    return { id: randomUUID(), position: index + 1, title: value(lesson.title, 160), content: value(lesson.content ?? '', 10000, false), videoUrl };
  });
  const courseId = randomUUID();
  await execute('INSERT INTO franchise_courses(id,title,description,availableAt,durationMinutes,storeIdsJson,lessonsJson,createdBy,createdAt) VALUES(?,?,?,?,?,?,?,?,?)',
    [courseId, value(title, 160), value(description, 5000, false), availableAt, durationMinutes, JSON.stringify(storeIds), JSON.stringify(units), req.user.id, new Date().toISOString()]);
  return { id: courseId };
})));

router.post('/courses/:id/lessons/:lessonId/complete', access, action(req => withTransaction(async () => {
  if (!req.user.storeId) throw fail('Usuário sem unidade vinculada.', 403);
  const course = await queryOne('SELECT * FROM franchise_courses WHERE id=? AND active=1', [uuid(req.params.id)]);
  if (!course) throw fail('Curso não encontrado.', 404);
  const { storeIds, lessons } = parse(course);
  if (course.availableAt > new Date().toISOString().slice(0, 10) || storeIds.length && !storeIds.includes(req.user.storeId)) throw fail('Curso não encontrado.', 404);
  if (!lessons.some(lesson => lesson.id === uuid(req.params.lessonId))) throw fail('Aula não encontrada.', 404);
  await execute('INSERT OR IGNORE INTO franchise_lesson_progress(courseId,lessonId,userId,storeId,completedAt) VALUES(?,?,?,?,?)',
    [course.id, req.params.lessonId, req.user.id, req.user.storeId, new Date().toISOString()]);
  const receipt = await queryOne('SELECT completedAt FROM franchise_lesson_progress WHERE courseId=? AND lessonId=? AND userId=?',
    [course.id, req.params.lessonId, req.user.id]);
  return { courseId: course.id, lessonId: req.params.lessonId, completedAt: receipt.completedAt };
})));

module.exports = router;
