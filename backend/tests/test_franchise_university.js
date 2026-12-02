const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-university-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'university-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseUniversity.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, '{}', now, now]);
  }
  const app = express(); app.use(express.json()); app.use('/api/franchise-university', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-university`;
    const call = (route, user, method = 'GET', payload) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`, 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const course = { title: 'Treinamento', description: 'Procedimentos', availableAt: '2026-01-01', durationMinutes: 30, storeIds: ['a'], lessons: [{ title: 'Introdução', content: 'Texto', videoUrl: '' }] };
    assert.equal((await call('/courses', 'store_a', 'POST', course)).status, 403);
    assert.equal((await call('/courses', 'manager', 'POST', { ...course, storeIds: ['unknown'] })).status, 400);
    assert.equal((await call('/courses', 'manager', 'POST', { ...course, availableAt: '2026-02-31' })).status, 400);
    const created = await call('/courses', 'manager', 'POST', course);
    assert.equal(created.status, 200); const { id } = await created.json();
    const a = (await (await call('/courses', 'store_a')).json()).find(item => item.id === id);
    assert.ok(a);
    assert.equal((await (await call('/courses', 'store_b')).json()).some(item => item.id === id), false);
    assert.equal((await call(`/courses/${id}/lessons/${a.lessons[0].id}/complete`, 'store_b', 'POST')).status, 404);
    const first = await (await call(`/courses/${id}/lessons/${a.lessons[0].id}/complete`, 'store_a', 'POST')).json();
    const second = await (await call(`/courses/${id}/lessons/${a.lessons[0].id}/complete`, 'store_a', 'POST')).json();
    assert.equal(first.completedAt, second.completedAt);
    assert.equal((await (await call('/courses', 'store_a')).json())[0].completedLessonIds.length, 1);
    assert.equal((await db.queryOne('SELECT COUNT(*) AS total FROM franchise_lesson_progress WHERE courseId=?', [id])).total, 1);
    console.log('Universidade: curso por unidade, progresso pessoal e confirmação idempotente OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-university-')) fs.rmSync(resolved, { recursive: true, force: true });
});
