const { Router } = require('express');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
const router = Router();
router.use(authMiddleware);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' ||
  (user.role !== 'unidade' && user.permissions?.['franchise:purchases:manage'] !== false && ['diretoria', 'comprador'].includes(user.role));
const canOrder = user => Boolean(user.storeId && user.permissions?.['nav:franchise_purchases'] !== false);
const access = (req, res, next) => manager(req.user) || canOrder(req.user) ? next() : res.status(403).json({ error: 'Acesso a compras indisponível.' });
const manage = (req, res, next) => manager(req.user) ? next() : res.status(403).json({ error: 'Sem permissão para gerenciar compras.' });
const orderer = (req, res, next) => canOrder(req.user) ? next() : res.status(403).json({ error: 'Usuário sem unidade de compra.' });
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[compras da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar a compra.' });
  }
};
const clean = (value, max) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw fail(`Informe texto de 1 a ${max} caracteres.`);
  return value.trim();
};
const id = value => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw fail('Identificador inválido.');
  return value;
};

router.get('/products', access, action(req => queryAll(`SELECT id,code,name,category,unit,priceCents,active
  FROM franchise_supply_products ${manager(req.user) ? '' : 'WHERE active=1'} ORDER BY name LIMIT 500`)));
router.post('/products', manage, action(async req => {
  const { code, name, category, unit, priceCents } = req.body || {};
  if (!Number.isSafeInteger(priceCents) || priceCents < 0 || priceCents > 100000000) throw fail('Preço em centavos inválido.');
  const item = { id: randomUUID(), code: clean(code, 60), name: clean(name, 160), category: clean(category, 100), unit: clean(unit, 30) };
  return withTransaction(async () => {
    if (await queryOne('SELECT id FROM franchise_supply_products WHERE code=?', [item.code])) throw fail('Código de produto já cadastrado.', 409);
    await execute('INSERT INTO franchise_supply_products(id,code,name,category,unit,priceCents,createdAt) VALUES(?,?,?,?,?,?,?)',
      [item.id, item.code, item.name, item.category, item.unit, priceCents, new Date().toISOString()]);
    return { id: item.id };
  });
}));
router.post('/products/:id/availability', manage, action(async req => {
  const productId = id(req.params.id);
  if (typeof req.body?.active !== 'boolean') throw fail('Disponibilidade inválida.');
  const product = await queryOne('SELECT id FROM franchise_supply_products WHERE id=?', [productId]);
  if (!product) throw fail('Produto não encontrado.', 404);
  await execute('UPDATE franchise_supply_products SET active=? WHERE id=?', [Number(req.body.active), productId]);
  return { id: productId, active: req.body.active };
}));

router.get('/orders', access, action(async req => {
  const scoped = !manager(req.user);
  const rows = await queryAll(`SELECT o.*,s.name AS storeName FROM franchise_supply_orders o
    JOIN stores s ON s.id=o.storeId ${scoped ? 'WHERE o.storeId=?' : ''} ORDER BY o.createdAt DESC LIMIT 200`, scoped ? [req.user.storeId] : []);
  return rows.map(({ itemsJson, ...row }) => ({ ...row, items: JSON.parse(itemsJson) }));
}));

router.post('/orders', orderer, action(async req => {
  const raw = req.body?.items;
  if (!Array.isArray(raw) || !raw.length || raw.length > 100 || raw.some(item =>
    !item || typeof item.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(item.id) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000)) throw fail('Carrinho inválido.');
  if (new Set(raw.map(item => item.id)).size !== raw.length) throw fail('Há produtos repetidos no carrinho.');
  return withTransaction(async () => {
    const store = await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [req.user.storeId]);
    if (!store) throw fail('Unidade indisponível.');
    const items = [];
    let totalCents = 0;
    for (const selected of raw) {
      const product = await queryOne('SELECT id,code,name,unit,priceCents FROM franchise_supply_products WHERE id=? AND active=1', [selected.id]);
      if (!product) throw fail('Produto não encontrado ou indisponível.');
      const lineTotal = product.priceCents * selected.quantity;
      totalCents += lineTotal;
      if (!Number.isSafeInteger(totalCents) || totalCents > 1000000000) throw fail('Total do pedido excede o limite.');
      items.push({ ...product, quantity: selected.quantity, lineTotal });
    }
    const orderId = randomUUID();
    const now = new Date().toISOString();
    await execute('INSERT INTO franchise_supply_orders(id,storeId,itemsJson,totalCents,status,requestedBy,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?)',
      [orderId, req.user.storeId, JSON.stringify(items), totalCents, 'requested', req.user.id, now, now]);
    return { id: orderId, totalCents, status: 'requested' };
  });
}));

router.post('/orders/:id/status', access, action(req => withTransaction(async () => {
  const orderId = id(req.params.id);
  const status = req.body?.status;
  const order = await queryOne('SELECT id,storeId,status FROM franchise_supply_orders WHERE id=?', [orderId]);
  if (!order || (!manager(req.user) && order.storeId !== req.user.storeId)) throw fail('Pedido não encontrado.', 404);
  const transitions = { requested: ['approved', 'rejected'], approved: ['fulfilled'], fulfilled: ['received'] };
  if (!transitions[order.status]?.includes(status)) throw fail('Transição de status inválida.', 409);
  if (status === 'received' && !canOrder(req.user)) throw fail('Somente a unidade confirma o recebimento.', 403);
  if (status !== 'received' && !manager(req.user)) throw fail('Somente a gestão atende pedidos.', 403);
  await execute(`UPDATE franchise_supply_orders SET status=?,updatedAt=?,${status === 'received' ? 'receivedBy' : 'reviewedBy'}=? WHERE id=?`,
    [status, new Date().toISOString(), req.user.id, orderId]);
  return { id: orderId, status };
})));

module.exports = router;
