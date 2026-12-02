const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-analytics-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'analytics-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseAnalytics.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const storeId of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [storeId, storeId, 'A', 1, 1]);
  for (const [userId, role, storeId] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [userId, userId, `${userId}@example.test`, 'test-only', role, 1, storeId, '{}', now, now]);
  }
  await db.execute('INSERT INTO franchise_checklist_templates(id,title,category,questionsJson,createdBy,createdAt) VALUES(?,?,?,?,?,?)',
    ['model', 'Limpeza', 'Operação', '["Limpo?"]', 'manager', now]);
  await db.execute('INSERT INTO franchise_checklist_runs(id,templateId,storeId,scheduledAt,status,answersJson,assignedBy,createdAt) VALUES(?,?,?,?,?,?,?,?)',
    ['run_a', 'model', 'a', '2026-12-01', 'completed', '[{"result":"yes","comment":""}]', 'manager', now]);
  await db.execute('INSERT INTO franchise_checklist_runs(id,templateId,storeId,scheduledAt,status,answersJson,assignedBy,createdAt) VALUES(?,?,?,?,?,?,?,?)',
    ['run_b', 'model', 'b', '2026-12-01', 'validation', '[{"result":"no","comment":""}]', 'manager', now]);
  await db.execute('INSERT INTO franchise_supply_orders(id,storeId,itemsJson,totalCents,status,requestedBy,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?)',
    ['order_a', 'a', '[]', 2500, 'received', 'store_a', now, now]);
  const app = express(); app.use('/api/franchise-analytics', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-analytics/summary`;
    const call = (user, query = '') => fetch(`${url}${query}`, { headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}` } });
    const admin = await (await call('manager')).json();
    assert.equal(admin.checklists, 2);
    assert.equal(admin.answers.yes, 1);
    assert.equal(admin.answers.no, 1);
    assert.equal(admin.orderValueCents, 2500);
    assert.equal(admin.stores.length, 2);
    const a = await (await call('store_a')).json();
    assert.equal(a.checklists, 1);
    assert.equal(a.answers.no, 0);
    assert.equal(a.stores.length, 1);
    const b = await (await call('store_b')).json();
    assert.equal(b.orderValueCents, 0);
    assert.equal(b.stores[0].storeId, 'b');
    assert.equal((await call('manager', '?from=bad')).status, 400);
    console.log('Analytics: totais reais, respostas e isolamento de indicadores por loja OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-analytics-')) fs.rmSync(resolved, { recursive: true, force: true });
});
