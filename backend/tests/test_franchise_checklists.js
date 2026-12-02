const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-checklists-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'checklists-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseChecklists.routes');

async function main() {
  await db.getDatabase();
  const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express();
  app.use(express.json());
  app.use('/api/franchise-checklists', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-checklists`;
    const token = id => jwt.sign({ id }, config.JWT_SECRET, { expiresIn: '1h' });
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const template = { title: 'Vistoria', category: 'Operação', description: '', questions: ['Limpeza?', 'Estoque?'] };
    assert.equal((await call('/templates', 'store_a', 'POST', template)).status, 403);
    assert.equal((await call('/templates', 'manager', 'POST', { ...template, questions: [] })).status, 400);
    const createdTemplate = await call('/templates', 'manager', 'POST', template);
    assert.equal(createdTemplate.status, 200);
    const { id: templateId } = await createdTemplate.json();
    assert.equal((await call('/runs', 'manager', 'POST', { templateId, storeId: 'a', scheduledAt: '2026-02-31' })).status, 400);
    const createdRun = await call('/runs', 'manager', 'POST', { templateId, storeId: 'a', scheduledAt: '2026-12-01' });
    assert.equal(createdRun.status, 200);
    const { id } = await createdRun.json();
    assert.equal((await (await call('/runs', 'store_b')).json()).some(run => run.id === id), false);
    assert.equal((await call(`/runs/${id}/start`, 'store_b', 'POST')).status, 404);
    assert.equal((await call(`/runs/${id}/submit`, 'store_a', 'POST', { answers: [] })).status, 409);
    assert.equal((await call(`/runs/${id}/start`, 'store_a', 'POST')).status, 200);
    assert.equal((await call(`/runs/${id}/start`, 'store_a', 'POST')).status, 409);
    assert.equal((await call(`/runs/${id}/submit`, 'store_a', 'POST', { answers: [{ result: 'yes', comment: '' }] })).status, 400);
    assert.equal((await call(`/runs/${id}/submit`, 'store_a', 'POST', { answers: [{ result: 'yes', comment: '' }, { result: 'no', comment: 'Repor' }] })).status, 200);
    assert.equal((await call(`/runs/${id}/validate`, 'store_a', 'POST')).status, 403);
    assert.equal((await call(`/runs/${id}/validate`, 'manager', 'POST')).status, 200);
    const completed = (await (await call('/runs', 'store_a')).json()).find(run => run.id === id);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.answers[1].comment, 'Repor');
    console.log('Checklists: modelo, agendamento, isolamento por loja, respostas e validação OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200));
  db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-checklists-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
