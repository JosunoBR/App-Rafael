const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router(); router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.['nav:franchise_units'] !== false);
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[unidades da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar a unidade.' });
  }
};
const validate = (value, max) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw fail(`Informe texto de 1 a ${max} caracteres.`);
  return value.trim();
};
const fields = body => {
  const name = validate(body?.name, 160);
  const shortName = body?.shortName ? validate(body.shortName, 80) : name;
  const cluster = validate(body?.cluster, 20);
  if (!Number.isFinite(body?.defaultWeight) || body.defaultWeight < 0 || body.defaultWeight > 100000) throw fail('Peso padrão inválido.');
  if (typeof body?.active !== 'boolean') throw fail('Situação inválida.');
  return { name, shortName, cluster, defaultWeight: body.defaultWeight, active: body.active };
};
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para alterar unidades.' });

router.get('/', action(req => {
  if (!manager(req.user) && !req.user.storeId) throw fail('Usuário sem unidade vinculada.', 403);
  if (!manager(req.user) && req.user.permissions?.['nav:franchise_units'] === false) throw fail('Acesso às unidades indisponível.', 403);
  return queryAll(`SELECT s.id,s.name,s.shortName,s.cluster,s.defaultWeight,s.active,
    (SELECT COUNT(*) FROM users u WHERE u.storeId=s.id AND u.ativo=1) AS activeUsers
    FROM stores s ${manager(req.user) ? '' : 'WHERE s.id=?'} ORDER BY s.name`, manager(req.user) ? [] : [req.user.storeId]);
}));

router.post('/', manage, action(req => withTransaction(async () => {
  const id = validate(req.body?.id, 100);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw fail('Código da unidade inválido.');
  if (await queryOne('SELECT id FROM stores WHERE id=?', [id])) throw fail('Código de unidade já cadastrado.', 409);
  const unit = fields(req.body);
  if (!unit.active) throw fail('Nova unidade deve começar ativa.');
  await execute('INSERT INTO stores(id,name,shortName,cluster,defaultWeight,active) VALUES(?,?,?,?,?,1)',
    [id, unit.name, unit.shortName, unit.cluster, unit.defaultWeight]);
  return { id };
})));

router.put('/:id', manage, action(req => withTransaction(async () => {
  const id = req.params.id;
  if (typeof id !== 'string' || id.length > 100) throw fail('Código inválido.');
  const current = await queryOne('SELECT id FROM stores WHERE id=?', [id]);
  if (!current) throw fail('Unidade não encontrada.', 404);
  const unit = fields(req.body);
  if (!unit.active && await queryOne('SELECT id FROM users WHERE storeId=? AND ativo=1 LIMIT 1', [id])) throw fail('Desvincule ou desative os usuários antes de desativar a unidade.', 409);
  await execute('UPDATE stores SET name=?,shortName=?,cluster=?,defaultWeight=?,active=? WHERE id=?',
    [unit.name, unit.shortName, unit.cluster, unit.defaultWeight, Number(unit.active), id]);
  return { id };
})));

module.exports = router;
