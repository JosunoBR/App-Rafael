const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-announcements-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'announcements-test.db';
const config = require('../src/config/environment');
const database = require('../src/config/database');
const routes = require('../src/routes/franchiseAnnouncements.routes');

async function run() {
  await database.getDatabase();
  for (const id of ['loja_test', 'loja_other']) {
    await database.execute('INSERT OR REPLACE INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  }
  const now = new Date().toISOString();
  for (const [id, role, storeId] of [['usr_root', 'root', null], ['usr_director', 'diretoria', null], ['usr_store_one', 'unidade', 'loja_test'], ['usr_store_two', 'unidade', 'loja_other']]) {
    await database.execute('INSERT OR REPLACE INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, storeId, '{}', now, now]);
  }
  const app = express();
  app.use(express.json());
  app.use('/api/franchise-announcements', routes);
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-announcements`;
    const tokenFor = (id, role) => jwt.sign({ id, role }, config.JWT_SECRET, { expiresIn: '1h' });
    const call = (suffix, token, options = {}) => fetch(`${url}${suffix}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const root = tokenFor('usr_root', 'root');
    const director = tokenFor('usr_director', 'diretoria');
    const one = tokenFor('usr_store_one', 'unidade');
    const two = tokenFor('usr_store_two', 'unidade');
    const body = { title: 'Comunicado válido', body: 'Conteúdo real de teste.', audience: 'selected', storeIds: ['loja_test'] };
    assert.equal((await call('', director)).status, 200);
    assert.equal((await call('', one)).status, 403);
    assert.equal((await call('', one, { method: 'POST', body: JSON.stringify(body) })).status, 403);
    assert.equal((await call('/inbox', director)).status, 403);
    assert.equal((await call('', root, { method: 'POST', body: JSON.stringify({ ...body, storeIds: ['missing'] }) })).status, 400);
    const created = await call('', root, { method: 'POST', body: JSON.stringify(body) });
    assert.equal(created.status, 200);
    const { id } = await created.json();
    assert.equal((await (await call('', root)).json()).find(item => item.id === id)?.storeIds[0], 'loja_test');
    assert.equal((await (await call('/inbox', one)).json()).find(item => item.id === id)?.readAt, null);
    assert.equal((await (await call('/inbox', two)).json()).some(item => item.id === id), false);
    assert.equal((await call(`/${id}/read`, two, { method: 'POST' })).status, 404);
    assert.equal((await call(`/${id}/archive`, one, { method: 'POST' })).status, 403);
    const first = await (await call(`/${id}/read`, one, { method: 'POST' })).json();
    const repeated = await (await call(`/${id}/read`, one, { method: 'POST' })).json();
    assert.equal(first.readAt, repeated.readAt);
    assert.equal((await database.queryOne('SELECT COUNT(*) AS count FROM franchise_announcement_reads WHERE announcementId=?', [id])).count, 1);
    assert.equal((await call(`/${id}/archive`, root, { method: 'POST' })).status, 200);
    assert.equal((await call(`/${id}/archive`, root, { method: 'POST' })).status, 409);
    assert.equal((await call(`/${id}/read`, one, { method: 'POST' })).status, 404);
    assert.equal((await (await call('/inbox', one)).json()).some(item => item.id === id), false);
    assert.equal((await database.queryOne('SELECT COUNT(*) AS count FROM franchise_announcement_audit WHERE announcementId=?', [id])).count, 2);
    console.log('Comunicados: autorização, entrega por loja, leitura, histórico e arquivamento OK');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200));
  database.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  const tempRoot = fs.realpathSync(os.tmpdir());
  if (resolved.startsWith(tempRoot + path.sep) && path.basename(resolved).startsWith('mega12-announcements-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
