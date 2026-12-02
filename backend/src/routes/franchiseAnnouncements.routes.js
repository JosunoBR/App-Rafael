const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth.middleware');
const announcements = require('../services/franchiseAnnouncements.service');

const router = Router();
router.use(authMiddleware);

const canManage = user => user.role === 'root' || user.id === 'usr_root' ||
  (user.role !== 'unidade' && user.permissions?.['franchise:announcements:manage'] !== false &&
    (user.role === 'diretoria' || user.role === 'faturamento' || user.permissions?.['franchise:announcements:manage'] === true));
const managerOnly = (req, res, next) => canManage(req.user) ? next() :
  res.status(403).json({ error: 'Sem permissão para gerenciar comunicados.' });
const storeOnly = (req, res, next) => req.user.storeId && req.user.permissions?.['nav:franchise_announcements'] !== false ? next() :
  res.status(403).json({ error: 'Acesso à caixa de entrada indisponível.' });

const action = work => async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await work(req));
  } catch (error) {
    if (!error.status) console.error('[comunicados da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar o comunicado.' });
  }
};

router.get('/inbox', storeOnly, action(req => announcements.inbox(req.user)));
router.post('/:id/read', storeOnly, action(req => announcements.markRead(req.user, req.params.id)));
router.get('/', managerOnly, action(() => announcements.list()));
router.post('/', managerOnly, action(req => announcements.publish(req.user, req.body)));
router.post('/:id/archive', managerOnly, action(req => announcements.archive(req.user, req.params.id)));

module.exports = router;
