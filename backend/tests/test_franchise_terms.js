const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-terms-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'terms-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseTerms.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-terms', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-terms`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const input = { code: 'dados', title: 'Dados de teste', body: 'Finalidade detalhada.', kind: 'consent', purpose: 'Uma finalidade', storeIds: ['a'] };
    assert.equal((await call('/', 'store_a', 'POST', input)).status, 403);
    assert.equal((await call('/', 'manager', 'POST', { ...input, purpose: '' })).status, 400);
    const created = await call('/', 'manager', 'POST', input);
    assert.equal(created.status, 200); const { id } = await created.json();
    assert.equal((await (await call('/', 'store_b')).json()).some(item => item.id === id), false);
    assert.equal((await call(`/${id}/accept`, 'store_b', 'POST', { confirmed: true })).status, 404);
    assert.equal((await call(`/${id}/accept`, 'store_a', 'POST', { confirmed: false })).status, 400);
    assert.equal((await call(`/${id}/accept`, 'store_a', 'POST', { confirmed: true })).status, 200);
    assert.equal((await call(`/${id}/accept`, 'store_a', 'POST', { confirmed: true })).status, 409);
    const newVersion = await call('/', 'manager', 'POST', { ...input, title: 'Atualização' });
    assert.equal(newVersion.status, 200); const second = await newVersion.json();
    assert.equal(second.version, 2);
    assert.equal((await (await call('/', 'store_a')).json()).some(item => item.id === id && item.status === 'superseded'), true);
    assert.equal((await call(`/${id}/revoke`, 'store_a', 'POST')).status, 200, 'Consentimento anterior permanece revogável.');
    assert.equal((await call(`/${id}/revoke`, 'store_a', 'POST')).status, 409);
    assert.equal((await (await call(`/${id}/audit`, 'manager')).json()).map(event => event.action).join(','), 'published,consented,revoked');
    const acknowledged = await call('/', 'manager', 'POST', { ...input, code: 'aviso', kind: 'acknowledgment', purpose: '' });
    const { id: noticeId } = await acknowledged.json();
    assert.equal((await call(`/${noticeId}/accept`, 'store_a', 'POST', { confirmed: true })).status, 200);
    assert.equal((await call(`/${noticeId}/revoke`, 'store_a', 'POST')).status, 409);
    console.log('Termos: versões, público por loja, ciência, consentimento, revogação e auditoria OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-terms-')) fs.rmSync(resolved, { recursive: true, force: true });
});
