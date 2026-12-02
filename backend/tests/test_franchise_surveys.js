const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-surveys-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'surveys-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseSurveys.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ...Array.from({ length: 5 }, (_, i) => [`store_${i}`, i === 0 ? 'unidade' : 'comprador', 'a']), ['other', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-surveys', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-surveys`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    assert.equal((await call('/nps/respond', 'manager', 'POST', { answer: 10 })).status, 403);
    assert.equal((await call('/nps/respond', 'store_0', 'POST', { answer: 11 })).status, 400);
    assert.equal((await call('/nes/respond', 'store_0', 'POST', { answer: 'inválido' })).status, 400);
    const answers = [10, 9, 8, 6, 0];
    for (let i = 0; i < answers.length; i++) assert.equal((await call('/nps/respond', `store_${i}`, 'POST', { answer: answers[i] })).status, 200);
    assert.equal((await call('/nps/respond', 'store_0', 'POST', { answer: 2 })).status, 409);
    const response = await db.queryOne("SELECT respondentDigest FROM franchise_survey_responses WHERE survey='nps' LIMIT 1");
    assert.ok(!response.respondentDigest.startsWith('store_'), 'Não armazenar id do usuário na resposta.');
    const managerDashboard = await (await call('/nps/dashboard', 'manager')).json();
    assert.equal(managerDashboard.overall.nps, 0);
    assert.equal(managerDashboard.stores.find(store => store.storeId === 'a').sampleSize, 5);
    assert.equal(managerDashboard.stores.find(store => store.storeId === 'b').suppressed, true);
    assert.equal((await (await call('/nps/dashboard', 'other')).json()).stores.length, 1);
    assert.equal((await call('/nes/respond', 'other', 'POST', { answer: 'triste' })).status, 200);
    const suppressed = await (await call('/nes/dashboard', 'manager')).json();
    assert.equal(suppressed.overall.suppressed, true);
    assert.equal(suppressed.stores.find(store => store.storeId === 'b').sampleSize, null);
    assert.equal((await call('/nps/dashboard?period=2026-13', 'manager')).status, 400);
    console.log('NES/NPS: resposta mensal, privacidade por amostra, cálculo e isolamento OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-surveys-')) fs.rmSync(resolved, { recursive: true, force: true });
});
