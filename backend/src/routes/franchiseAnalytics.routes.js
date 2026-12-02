const { Router } = require('express');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll } = require('../config/database');
const router = Router(); router.use(authMiddleware);

router.get('/summary', async (req, res) => {
  try {
    const manager = req.user.id === 'usr_root' || req.user.role === 'root' ||
      (req.user.role === 'diretoria' && req.user.permissions?.['nav:franchise_analytics'] !== false);
    if (!manager && (!req.user.storeId || req.user.permissions?.['nav:franchise_analytics'] === false)) {
      return res.status(403).json({ error: 'Sem acesso aos indicadores.' });
    }
    const storeId = manager ? null : req.user.storeId;
    const date = req.query.from;
    if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date)) {
      return res.status(400).json({ error: 'Data inicial inválida.' });
    }
    const scope = storeId ? ' AND storeId=?' : '';
    const params = storeId ? [storeId] : [];
    const from = date ? `${date}T00:00:00.000Z` : null;
    const dateScope = from ? ' AND createdAt>=?' : '';
    const [checklists, purchases, projects, announcements] = await Promise.all([
      queryAll(`SELECT storeId,status,answersJson FROM franchise_checklist_runs WHERE 1=1${scope}${dateScope}`, from ? [...params, from] : params),
      queryAll(`SELECT storeId,status,totalCents FROM franchise_supply_orders WHERE 1=1${scope}${dateScope}`, from ? [...params, from] : params),
      queryAll(`SELECT storeId,status FROM franchise_projects WHERE 1=1${scope}${dateScope}`, from ? [...params, from] : params),
      queryAll(`SELECT a.id FROM franchise_announcements a WHERE a.status='published'${from ? ' AND a.createdAt>=?' : ''}
        ${storeId ? " AND (a.audience='all' OR EXISTS (SELECT 1 FROM franchise_announcement_targets t WHERE t.announcementId=a.id AND t.storeId=?))" : ''}`,
        [from, storeId].filter(Boolean)),
    ]);
    const stores = manager ? await queryAll('SELECT id,name FROM stores WHERE active=1 ORDER BY name') :
      await queryAll('SELECT id,name FROM stores WHERE id=?', [storeId]);
    const answerCounts = { yes: 0, no: 0, na: 0 };
    for (const run of checklists) {
      if (!run.answersJson) continue;
      for (const answer of JSON.parse(run.answersJson)) if (Object.hasOwn(answerCounts, answer.result)) answerCounts[answer.result] += 1;
    }
    const rows = stores.map(store => ({
      storeId: store.id, storeName: store.name,
      checklists: checklists.filter(item => item.storeId === store.id).length,
      pendingChecklists: checklists.filter(item => item.storeId === store.id && item.status !== 'completed').length,
      orders: purchases.filter(item => item.storeId === store.id).length,
      receivedOrders: purchases.filter(item => item.storeId === store.id && item.status === 'received').length,
      projects: projects.filter(item => item.storeId === store.id).length,
      completedProjects: projects.filter(item => item.storeId === store.id && item.status === 'completed').length,
    }));
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      checklists: checklists.length, completedChecklists: checklists.filter(item => item.status === 'completed').length,
      answers: answerCounts, orders: purchases.length,
      receivedOrders: purchases.filter(item => item.status === 'received').length,
      orderValueCents: purchases.reduce((sum, item) => sum + item.totalCents, 0),
      projects: projects.length, completedProjects: projects.filter(item => item.status === 'completed').length,
      announcements: announcements.length, stores: rows,
    });
  } catch (error) {
    console.error('[analytics da rede]', error.message);
    return res.status(500).json({ error: 'Não foi possível carregar indicadores.' });
  }
});

module.exports = router;
