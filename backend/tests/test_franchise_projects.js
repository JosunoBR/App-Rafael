const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-projects-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'projects-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseProjects.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-projects', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-projects`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    assert.equal((await call('/', 'store_a', 'POST', { name: 'Abertura', storeId: 'a' })).status, 403);
    const created = await call('/', 'manager', 'POST', { name: 'Abertura', storeId: 'a' });
    assert.equal(created.status, 200); const { id } = await created.json();
    assert.equal((await call(`/${id}/complete`, 'manager', 'POST')).status, 409);
    assert.equal((await call(`/${id}/tasks`, 'manager', 'POST', { title: 'Organizar loja', assignedTo: 'store_b' })).status, 400);
    assert.equal((await call(`/${id}/tasks`, 'manager', 'POST', { title: 'Data incorreta', dueDate: '2026-02-31' })).status, 400);
    const taskCreated = await call(`/${id}/tasks`, 'manager', 'POST', { title: 'Organizar loja', dueDate: '2026-12-15', assignedTo: 'store_a' });
    assert.equal(taskCreated.status, 200); const { id: taskId } = await taskCreated.json();
    assert.equal((await (await call('/', 'store_b')).json()).some(project => project.id === id), false);
    assert.equal((await call(`/${id}/tasks/${taskId}/submit`, 'store_b', 'POST', { note: 'Invasão' })).status, 404);
    assert.equal((await call(`/${id}/tasks/${taskId}/submit`, 'store_a', 'POST', { note: '' })).status, 400);
    assert.equal((await call(`/${id}/tasks/${taskId}/submit`, 'store_a', 'POST', { note: 'Concluída' })).status, 200);
    assert.equal((await call(`/${id}/tasks/${taskId}/approve`, 'store_a', 'POST')).status, 403);
    assert.equal((await call(`/${id}/complete`, 'manager', 'POST')).status, 409);
    assert.equal((await call(`/${id}/tasks/${taskId}/approve`, 'manager', 'POST')).status, 200);
    assert.equal((await call(`/${id}/complete`, 'manager', 'POST')).status, 200);
    assert.equal((await call(`/${id}/tasks`, 'manager', 'POST', { title: 'Tardia' })).status, 409);
    assert.equal((await (await call('/', 'store_a')).json())[0].tasks[0].completionNote, 'Concluída');
    console.log('Implantação: projeto, atribuição, isolamento, envio, aprovação e conclusão OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-projects-')) fs.rmSync(resolved, { recursive: true, force: true });
});
