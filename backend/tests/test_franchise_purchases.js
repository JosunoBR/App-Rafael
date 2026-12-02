const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-purchases-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'purchases-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchisePurchases.routes');

async function main() {
  await db.getDatabase();
  const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-purchases', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-purchases`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const product = { code: 'SAC-1', name: 'Sacolas', category: 'Embalagens', unit: 'pacote', priceCents: 1299 };
    assert.equal((await call('/products', 'store_a', 'POST', product)).status, 403);
    const created = await call('/products', 'manager', 'POST', product);
    assert.equal(created.status, 200);
    const { id: productId } = await created.json();
    assert.equal((await call('/products', 'manager', 'POST', product)).status, 409);
    assert.equal((await call('/orders', 'manager', 'POST', { items: [{ id: productId, quantity: 2 }] })).status, 403);
    assert.equal((await call('/orders', 'store_a', 'POST', { items: [{ id: productId, quantity: 0 }] })).status, 400);
    const requested = await call('/orders', 'store_a', 'POST', { items: [{ id: productId, quantity: 2, priceCents: 1 }] });
    assert.equal(requested.status, 200);
    const order = await requested.json();
    assert.equal(order.totalCents, 2598, 'Preço enviado pelo cliente deve ser ignorado.');
    assert.equal((await (await call('/orders', 'store_b')).json()).some(item => item.id === order.id), false);
    assert.equal((await call(`/orders/${order.id}/status`, 'store_b', 'POST', { status: 'received' })).status, 404);
    assert.equal((await call(`/orders/${order.id}/status`, 'store_a', 'POST', { status: 'approved' })).status, 403);
    assert.equal((await call(`/orders/${order.id}/status`, 'manager', 'POST', { status: 'approved' })).status, 200);
    assert.equal((await call(`/orders/${order.id}/status`, 'manager', 'POST', { status: 'received' })).status, 409);
    assert.equal((await call(`/orders/${order.id}/status`, 'manager', 'POST', { status: 'fulfilled' })).status, 200);
    assert.equal((await call(`/orders/${order.id}/status`, 'store_a', 'POST', { status: 'received' })).status, 200);
    assert.equal((await call(`/orders/${order.id}/status`, 'store_a', 'POST', { status: 'received' })).status, 409);
    assert.equal((await (await call('/orders', 'store_a')).json())[0].items[0].priceCents, 1299);
    console.log('Compras: catálogo, preço no servidor, isolamento por loja e transições OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-purchases-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
