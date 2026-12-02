const { Router } = require('express');
const { randomUUID, randomBytes, hkdfSync, createCipheriv, createDecipheriv } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { dbPath, queryAll, queryOne, execute } = require('../config/database');
require('../config/environment');

const router = Router(); router.use(authMiddleware);
const directory = path.join(path.dirname(dbPath), 'franchise-documents');
const secret = process.env.FRANCHISE_FILE_KEY || process.env.JWT_SECRET;
const key = secret ? Buffer.from(hkdfSync('sha256', secret, 'Mega12/franchise/documents/v1', 'AES-256-GCM-document-key', 32)) : null;
const limit = 20 * 1024 * 1024;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' || user.role === 'diretoria';
const canSeeStore = (user, storeId, personId) => manager(user) ||
  (user.storeId === storeId && !personId && user.permissions?.['nav:franchise_documents'] === true);
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); await work(req, res); }
  catch (error) {
    if (!error.status) console.error('[documentos da rede]', error.message);
    if (!res.headersSent) res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o documento.' });
  }
};
const secure = () => { if (!key) throw fail('Configure a chave de proteção dos documentos no servidor.', 503); };
const uuid = value => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw fail('Documento inválido.');
  return value;
};
const crypt = content => {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key, iv);
  return { content: Buffer.concat([cipher.update(content), cipher.final()]), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex') };
};
const decrypt = (content, iv, tag) => {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(content), decipher.final()]);
};

router.get('/people', action(async (req, res) => {
  if (!manager(req.user)) return res.status(403).json({ error: 'Diretório restrito à diretoria.' });
  res.json(await queryAll(`SELECT u.id,u.nome,u.cargo,u.role,u.storeId,s.name AS storeName FROM users u
    LEFT JOIN stores s ON s.id=u.storeId WHERE u.ativo=1 AND u.id<>'usr_root' ORDER BY u.nome LIMIT 500`));
}));

router.get('/stores/:storeId', action(async (req, res) => {
  secure();
  const storeId = req.params.storeId;
  if (!canSeeStore(req.user, storeId, null)) throw fail('Unidade não encontrada.', 404);
  const store = await queryOne('SELECT id,name FROM stores WHERE id=?', [storeId]);
  if (!store) throw fail('Unidade não encontrada.', 404);
  const rows = await queryAll(`SELECT id,storeId,personId,encryptedName,nameIv,nameTag,mimeType,sizeBytes,uploadedAt
    FROM franchise_document_files WHERE storeId=? ${manager(req.user) ? '' : 'AND personId IS NULL'} ORDER BY uploadedAt DESC LIMIT 200`, [storeId]);
  res.json({ store, documents: rows.map(({ encryptedName, nameIv, nameTag, ...record }) => ({ ...record,
    name: decrypt(Buffer.from(encryptedName, 'base64'), nameIv, nameTag).toString('utf8'),
  })) });
}));

router.post('/stores/:storeId/files', action(async (req, res) => {
  if (!manager(req.user)) throw fail('Somente a diretoria pode arquivar documentos.', 403);
  secure();
  const store = await queryOne('SELECT id FROM stores WHERE id=?', [req.params.storeId]);
  if (!store) throw fail('Unidade não encontrada.', 404);
  const personId = req.headers['x-person-id'] || null;
  if (personId && !await queryOne('SELECT id FROM users WHERE id=? AND storeId=? AND ativo=1', [personId, store.id])) throw fail('Pessoa não pertence à unidade.');
  let name;
  try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch { throw fail('Nome inválido.'); }
  if (!name || name.length > 180 || /[\\/\x00-\x1f\x7f]/.test(name)) throw fail('Nome inválido.');
  const mimeType = req.headers['content-type'];
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) throw fail('Envie PDF, JPG, PNG ou WebP.', 415);
  if (Number(req.headers['content-length']) > limit) throw fail('Documento excede 20 MB.', 413);
  let length = 0; const chunks = [];
  for await (const chunk of req) { length += chunk.length; if (length > limit) throw fail('Documento excede 20 MB.', 413); chunks.push(chunk); }
  if (!length) throw fail('Documento vazio.');
  const original = Buffer.concat(chunks);
  const valid = mimeType === 'application/pdf' ? original.subarray(0, 5).toString() === '%PDF-' :
    mimeType === 'image/jpeg' ? original.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) :
    mimeType === 'image/png' ? original.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) :
    original.subarray(0, 4).toString() === 'RIFF' && original.subarray(8, 12).toString() === 'WEBP';
  if (!valid) throw fail('Formato do arquivo não corresponde ao informado.');
  const file = crypt(original), title = crypt(Buffer.from(name, 'utf8')), id = randomUUID();
  await fs.mkdir(directory, { recursive: true });
  const destination = path.join(directory, id);
  try {
    await fs.writeFile(destination, file.content, { flag: 'wx', mode: 0o600 });
    await execute(`INSERT INTO franchise_document_files(id,storeId,personId,encryptedName,nameIv,nameTag,fileIv,fileTag,mimeType,sizeBytes,uploadedBy,uploadedAt)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, [id, store.id, personId, title.content.toString('base64'), title.iv, title.tag, file.iv, file.tag,
      mimeType, length, req.user.id, new Date().toISOString()]);
    res.json({ id, name, sizeBytes: length });
  } catch (error) { await fs.rm(destination, { force: true }).catch(() => {}); throw error; }
}));

router.get('/files/:id', action(async (req, res) => {
  secure();
  const doc = await queryOne('SELECT * FROM franchise_document_files WHERE id=?', [uuid(req.params.id)]);
  if (!doc || !canSeeStore(req.user, doc.storeId, doc.personId)) throw fail('Documento não encontrado.', 404);
  const encrypted = await fs.readFile(path.join(directory, doc.id));
  const content = decrypt(encrypted, doc.fileIv, doc.fileTag);
  const name = decrypt(Buffer.from(doc.encryptedName, 'base64'), doc.nameIv, doc.nameTag).toString('utf8');
  res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="documento-${doc.id}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(content);
}));

module.exports = router;
