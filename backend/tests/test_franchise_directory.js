const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-directory-'));
process.env.DB_DIR = isolatedDir;
process.env.DB_FILENAME = 'directory-test.db';
const config = require('../src/config/environment');
const db = require('../src/config/database');
const routes = require('../src/routes/franchiseDirectory.routes');

async function main() {
  await db.getDatabase(); const now = new Date().toISOString();
  for (const id of ['a', 'b']) await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, id, 'A', 1, 1]);
  for (const [id, role, store, permissions] of [['manager', 'diretoria', null, '{}'], ['store_a', 'unidade', 'a', '{"nav:franchise_documents":true}'], ['store_b', 'unidade', 'b', '{"nav:franchise_documents":true}']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, 'test-only', role, 1, store, permissions, now, now]);
  }
  const app = express(); app.use('/api/franchise-directory', routes);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/franchise-directory`;
    const call = (route, user, method = 'GET', body, personId) => fetch(`${url}${route}`, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ id: user }, config.JWT_SECRET, { expiresIn: '1h' })}`,
        'X-File-Name': encodeURIComponent('contrato_pessoal.pdf'), 'Content-Type': 'application/pdf', ...(personId ? { 'X-Person-Id': personId } : {}) },
      ...(body ? { body } : {}),
    });
    const pdf = Buffer.from('%PDF-1.7\nPDF fake de teste, sem dados reais.');
    assert.equal((await call('/people', 'store_a')).status, 403);
    assert.equal((await call('/stores/b', 'store_a')).status, 404);
    assert.equal((await call('/stores/a/files', 'store_a', 'POST', pdf)).status, 403);
    assert.equal((await call('/stores/a/files', 'manager', 'POST', pdf, 'store_b')).status, 400);
    const uploaded = await call('/stores/a/files', 'manager', 'POST', pdf);
    assert.equal(uploaded.status, 200); const { id } = await uploaded.json();
    const encrypted = fs.readFileSync(path.join(isolatedDir, 'franchise-documents', id));
    assert.equal(encrypted.equals(pdf), false);
    const metadata = await db.queryOne('SELECT encryptedName FROM franchise_document_files WHERE id=?', [id]);
    assert.equal(metadata.encryptedName.includes('contrato_pessoal'), false);
    assert.equal((await (await call('/stores/a', 'store_a')).json()).documents[0].name, 'contrato_pessoal.pdf');
    assert.equal((await call(`/files/${id}`, 'store_b')).status, 404);
    assert.deepEqual(Buffer.from(await (await call(`/files/${id}`, 'store_a')).arrayBuffer()), pdf);
    const privateDoc = await call('/stores/a/files', 'manager', 'POST', pdf, 'store_a');
    assert.equal(privateDoc.status, 200); const { id: privateId } = await privateDoc.json();
    assert.equal((await (await call('/stores/a', 'store_a')).json()).documents.some(item => item.id === privateId), false);
    assert.equal((await call(`/files/${privateId}`, 'store_a')).status, 404);
    assert.equal((await (await call('/stores/a', 'manager')).json()).documents.length, 2);
    console.log('Pessoas/Docs: nomes e arquivos cifrados, acesso por unidade e documento pessoal restrito OK');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await new Promise(resolve => setTimeout(resolve, 2200)); db.flushDatabaseToDisk();
  const resolved = path.resolve(isolatedDir);
  if (resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-directory-')) fs.rmSync(resolved, { recursive: true, force: true });
});
