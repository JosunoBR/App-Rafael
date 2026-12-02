const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-journeys-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'journeys-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseJourneys.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-journeys', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-journeys`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const input = { title: 'Roteiro', storeId: 'a', responsibleId: 'store_a', tags: ['visita'], activities: [{ title: 'Fotos', dueDate: '2026-12-15' }] };
    assert.equal((await call('/', 'store_a', 'POST', input)).status, 403);
    assert.equal((await call('/', 'manager', 'POST', { ...input, responsibleId: 'store_b' })).status, 400);
    assert.equal((await call('/', 'manager', 'POST', { ...input, activities: [{ title: 'Inválida', dueDate: '2026-02-31' }] })).status, 400);
    const created = await call('/', 'manager', 'POST', input);
    assert.equal(created.status, 200); const { id } = await created.json();
    assert.equal((await call(`/${id}/complete`, 'manager', 'POST')).status, 409);
    assert.equal((await (await call('/', 'store_b')).json()).some(item => item.id === id), false);
    const journey = (await (await call('/', 'store_a')).json()).find(item => item.id === id);
    assert.equal(journey.trail[0].action, 'created');
    const activityId = journey.activities[0].id;
    assert.equal((await call(`/${id}/activities/${activityId}/done`, 'store_b', 'POST', { note: 'Invadindo' })).status, 404);
    assert.equal((await call(`/${id}/activities/${activityId}/done`, 'store_a', 'POST', { note: 'Executada' })).status, 200);
    assert.equal((await call(`/${id}/activities/${activityId}/done`, 'store_a', 'POST', { note: 'Duplicada' })).status, 409);
    assert.equal((await call(`/${id}/complete`, 'manager', 'POST')).status, 200);
    const completed = (await (await call('/', 'store_a')).json()).find(item => item.id === id);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.trail.length, 3);
    console.log('Jornadas: atividades, responsável, isolamento e trilha de ações OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-journeys-')) fs.rmSync(resolved, { recursive: true, force: true });
});
