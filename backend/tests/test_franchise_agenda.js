const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-agenda-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'agenda-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseAgenda.routes');

async function main() {
  await db.getDatabase();
  const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-agenda', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-agenda`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const event = { title: 'Reunião', storeId: 'a', startsAt: '2026-12-01T13:00:00.000Z', endsAt: '2026-12-01T14:00:00.000Z', participants: 'Gerência', agenda: 'Pauta de teste' };
    assert.equal((await call('/', 'store_a', 'POST', event)).status, 403);
    assert.equal((await call('/', 'manager', 'POST', { ...event, endsAt: event.startsAt })).status, 400);
    assert.equal((await call('/', 'manager', 'POST', { ...event, storeId: 'missing' })).status, 400);
    const created = await call('/', 'manager', 'POST', event);
    assert.equal(created.status, 200);
    const { id } = await created.json();
    assert.equal((await (await call('/', 'store_a')).json()).some(item => item.id === id), true);
    assert.equal((await (await call('/', 'store_b')).json()).some(item => item.id === id), false);
    assert.equal((await call(`/${id}/close`, 'store_a', 'POST', { status: 'completed', minutes: 'Teste' })).status, 403);
    assert.equal((await call(`/${id}/close`, 'manager', 'POST', { status: 'completed', minutes: '' })).status, 400);
    assert.equal((await call(`/${id}/close`, 'manager', 'POST', { status: 'completed', minutes: 'Realizada a reunião' })).status, 200);
    assert.equal((await call(`/${id}/close`, 'manager', 'POST', { status: 'cancelled' })).status, 409);
    const saved = (await (await call('/', 'store_a')).json()).find(item => item.id === id);
    assert.equal(saved.minutes, 'Realizada a reunião');
    assert.equal(saved.status, 'completed');
    console.log('Agenda: criação, horários, isolamento por unidade e registro de reunião OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-agenda-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
