const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-units-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'units-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseUnits.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', ['a', 'Loja A', 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-units', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-units`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const input = { id: 'b', name: 'Loja B', shortName: 'B', cluster: 'B', defaultWeight: 1, active: true };
    assert.equal((await call('/', 'store_a', 'POST', input)).status, 403);
    assert.equal((await call('/', 'manager', 'POST', { ...input, id: '../b' })).status, 400);
    assert.equal((await call('/', 'manager', 'POST', input)).status, 200);
    assert.equal((await call('/', 'manager', 'POST', input)).status, 409);
    const byStore = await (await call('/', 'store_a')).json();
    assert.equal(byStore.length, 1);
    assert.equal(byStore[0].activeUsers, 1);
    assert.equal((await call('/a', 'manager', 'PUT', { ...input, active: false })).status, 409, 'Não desativar unidade com usuário ativo.');
    assert.equal((await call('/b', 'manager', 'PUT', { ...input, name: 'Loja B atualizada', active: false })).status, 200);
    assert.equal((await (await call('/', 'manager')).json()).find(unit => unit.id === 'b').active, 0);
    assert.equal((await (await call('/', 'manager')).json()).find(unit => unit.id === 'a').name, 'Loja A');
    console.log('Unidades: cadastro individual, atualização, acesso por loja e proteção de vínculos OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-units-')) fs.rmSync(resolved, { recursive: true, force: true });
});
