const { Router } = require('express');
const { randomUUID, randomBytes, hkdfSync, createCipheriv, createDecipheriv } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { dbPath, queryAll, queryOne, execute, withTransaction } = require('../config/database');
require('../config/environment');

const router = Router(); router.use(authMiddleware);
const directory = path.join(path.dirname(dbPath), 'franchise-evidence');
const maxBytes = 5 * 1024 * 1024;
const encryptionSecret = process.env.FRANCHISE_FILE_KEY || process.env.JWT_SECRET;
const key = encryptionSecret ? Buffer.from(hkdfSync('sha256', encryptionSecret,
  'Mega12/franchise/evidence/v1', 'AES-256-GCM-file-key', 32)) : null;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const manager = user => user.id === 'usr_root' || user.role === 'root' || user.role === 'diretoria';
const uuid = value => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw fail('Identificador inválido.');
  return value;
};
const parentFor = async (user, type, parentId) => {
  uuid(parentId);
  if (!['checklist', 'project_task'].includes(type)) throw fail('Tipo de evidência inválido.');
  const row = type === 'checklist' ?
    await queryOne('SELECT id,storeId,status FROM franchise_checklist_runs WHERE id=?', [parentId]) :
    await queryOne(`SELECT t.id,p.storeId,p.status FROM franchise_project_tasks t
      JOIN franchise_projects p ON p.id=t.projectId WHERE t.id=?`, [parentId]);
  if (!row || (!manager(user) && row.storeId !== user.storeId)) throw fail('Registro não encontrado.', 404);
  if (!manager(user) && user.permissions?.[type === 'checklist' ? 'nav:franchise_checklists' : 'nav:franchise_implementation'] === false) throw fail('Acesso negado.', 403);
  return row;
};
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); await work(req, res); }
  catch (error) {
    if (!error.status) console.error('[evidências da rede]', error.message);
    if (!res.headersSent) res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar a imagem.' });
  }
};

router.get('/list/:type/:parentId', action(async (req, res) => {
  await parentFor(req.user, req.params.type, req.params.parentId);
  res.json(await queryAll(`SELECT id,parentType,parentId,name,mimeType,sizeBytes,uploadedAt,uploadedBy
    FROM franchise_evidence WHERE parentType=? AND parentId=? ORDER BY uploadedAt`, [req.params.type, req.params.parentId]));
}));

router.post('/:type/:parentId', action(async (req, res) => {
  if (!key) throw fail('Configure a chave de proteção das imagens no servidor.', 503);
  const parent = await parentFor(req.user, req.params.type, req.params.parentId);
  if (parent.status === 'completed') throw fail('Registro concluído não aceita novas imagens.', 409);
  if (parent.status === 'validation' && !manager(req.user)) throw fail('Vistoria em validação não aceita novas imagens.', 409);
  let name;
  try { name = decodeURIComponent(req.headers['x-file-name'] || ''); } catch { throw fail('Nome do arquivo inválido.'); }
  if (!name || name.length > 180 || /[\\/\x00-\x1f\x7f]/.test(name)) throw fail('Nome do arquivo inválido.');
  const mimeType = req.headers['content-type'];
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) throw fail('Envie imagem JPG, PNG ou WebP.', 415);
  if (Number(req.headers['content-length']) > maxBytes) throw fail('Imagem excede 5 MB.', 413);
  const chunks = []; let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw fail('Imagem excede 5 MB.', 413);
    chunks.push(chunk);
  }
  if (!total) throw fail('Imagem vazia.');
  const original = Buffer.concat(chunks);
  const png = original.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const jpg = original.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  const webp = original.subarray(0, 4).toString() === 'RIFF' && original.subarray(8, 12).toString() === 'WEBP';
  if (!(mimeType === 'image/png' && png || mimeType === 'image/jpeg' && jpg || mimeType === 'image/webp' && webp)) throw fail('O conteúdo da imagem não corresponde ao formato informado.');
  const id = randomUUID(); const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(original), cipher.final()]);
  const authTag = cipher.getAuthTag();
  await fs.mkdir(directory, { recursive: true });
  const destination = path.join(directory, id);
  try {
    await fs.writeFile(destination, encrypted, { flag: 'wx', mode: 0o600 });
    await withTransaction(async () => {
      const count = await queryOne('SELECT COUNT(*) AS total FROM franchise_evidence WHERE parentType=? AND parentId=?', [req.params.type, parent.id]);
      if (count.total >= 20) throw fail('Limite de 20 imagens por registro atingido.', 409);
      await execute(`INSERT INTO franchise_evidence(id,parentType,parentId,storeId,name,mimeType,sizeBytes,iv,authTag,uploadedBy,uploadedAt)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`, [id, req.params.type, parent.id, parent.storeId, name, mimeType, total,
        iv.toString('hex'), authTag.toString('hex'), req.user.id, new Date().toISOString()]);
    });
    res.json({ id, name, mimeType, sizeBytes: total });
  } catch (error) { await fs.rm(destination, { force: true }).catch(() => {}); throw error; }
}));

router.get('/:id/download', action(async (req, res) => {
  if (!key) throw fail('Configure a chave de proteção das imagens no servidor.', 503);
  const evidence = await queryOne('SELECT * FROM franchise_evidence WHERE id=?', [uuid(req.params.id)]);
  if (!evidence) throw fail('Imagem não encontrada.', 404);
  await parentFor(req.user, evidence.parentType, evidence.parentId);
  const encrypted = await fs.readFile(path.join(directory, evidence.id));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(evidence.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(evidence.authTag, 'hex'));
  const original = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="evidencia-${evidence.id}"; filename*=UTF-8''${encodeURIComponent(evidence.name)}`);
  res.send(original);
}));

module.exports = router;
