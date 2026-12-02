const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-evidence-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'evidence-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseEvidence.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, storeId] of [['manager', 'diretoria', null], ['store_a', 'unidade', 'a'], ['store_b', 'unidade', 'b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, storeId, '{}', now, now]);
  }
  const runId = '00000000-0000-4000-8000-000000000011';
  const taskId = '00000000-0000-4000-8000-000000000022';
  await db.execute('INSERT INTO franchise_checklist_templates(id,title,category,questionsJson,createdBy,createdAt) VALUES(?,?,?,?,?,?)', ['model', 'Modelo', 'Teste', '["Pergunta"]', 'manager', now]);
  await db.execute('INSERT INTO franchise_checklist_runs(id,templateId,storeId,scheduledAt,status,assignedBy,createdAt) VALUES(?,?,?,?,?,?,?)', [runId, 'model', 'a', '2026-12-01', 'in_progress', 'manager', now]);
  await db.execute('INSERT INTO franchise_projects(id,name,storeId,status,createdBy,createdAt) VALUES(?,?,?,?,?,?)', ['project', 'Abertura', 'a', 'active', 'manager', now]);
  await db.execute('INSERT INTO franchise_project_tasks(id,projectId,title,status,createdAt) VALUES(?,?,?,?,?)', [taskId, 'project', 'Visita', 'open', now]);
  const app = express(); app.use('/api/franchise-evidence', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-evidence`;
    const call = (route, user, method = 'GET', body, mime = 'image/png') => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`,
        'X-File-Name': encodeURIComponent('evidência.png'), 'Content-Type': mime },
      ...(body ? { body } : {}),
    });
    const png = Buffer.from('89504e470d0a1a0a0000000049454e44', 'hex');
    assert.equal((await call(`/checklist/${runId}`, 'store_b', 'POST', png)).status, 404);
    assert.equal((await call(`/checklist/${runId}`, 'store_a', 'POST', Buffer.from('not an image'))).status, 400);
    const uploaded = await call(`/checklist/${runId}`, 'store_a', 'POST', png);
    assert.equal(uploaded.status, 200);
    const { id } = await uploaded.json();
    const raw = fs.readFileSync(path.join(isolatedDir, 'franchise-evidence', id));
    assert.equal(raw.equals(png), false, 'Imagem deve ser cifrada em repouso.');
    assert.equal((await (await call(`/list/checklist/${runId}`, 'store_a')).json()).length, 1);
    assert.equal((await call(`/${id}/download`, 'store_b')).status, 404);
    const downloaded = await call(`/${id}/download`, 'store_a');
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png);
    assert.equal((await call(`/project_task/${taskId}`, 'store_a', 'POST', png)).status, 200);
    await db.execute("UPDATE franchise_checklist_runs SET status='completed' WHERE id=?", [runId]);
    assert.equal((await call(`/checklist/${runId}`, 'store_a', 'POST', png)).status, 409);
    console.log('Evidências: imagem autenticada, isolamento por unidade e criptografia em repouso OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-evidence-')) fs.rmSync(resolved, { recursive: true, force: true });
});
