const { Router } = require('express');
const { dbPath } = require('../config/database');

const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const orderRoutes = require('./order.routes');
const supplierRoutes = require('./supplier.routes');
const productRoutes = require('./product.routes');
const auditRoutes = require('./audit.routes');
const exportRoutes = require('./export.routes');
const configRoutes = require('./config.routes');
const stockRoutes = require('./stock.routes');
const separationPresetRoutes = require('./separationPreset.routes');
const fiscalPresetRoutes = require('./fiscalPreset.routes');
const paymentConditionRoutes = require('./paymentCondition.routes');
const financialRoutes = require('./financial.routes');
const adminRoutes = require('./admin.routes');

const router = Router();

// Health check
router.get('/health', (req, res) => {
  res.json({
    status: 'online',
    architecture: 'Clean Architecture (SRP + DIP + RBAC + SQLite Relational)',
    database: 'SQLite (mega12.db)',
    path: dbPath,
    timestamp: new Date().toISOString()
  });
});

// Modular Routes
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/orders', orderRoutes);
router.use('/suppliers', supplierRoutes);
router.use('/products', productRoutes);
router.use('/stock', stockRoutes);
router.use('/config', configRoutes);
router.use('/separation-presets', separationPresetRoutes);
router.use('/fiscal-presets', fiscalPresetRoutes);
router.use('/payment-conditions', paymentConditionRoutes);
router.use('/financial', financialRoutes);
router.use('/goals', require('./goals.routes'));
router.use('/holidays', require('./holidays.routes'));
router.use('/calendar-memos', require('./calendarMemos.routes'));
router.use('/franchise-announcements', require('./franchiseAnnouncements.routes'));
  router.use('/franchise-checklists', require('./franchiseChecklists.routes'));
  router.use('/franchise-purchases', require('./franchisePurchases.routes'));
  router.use('/franchise-agenda', require('./franchiseAgenda.routes'));
  router.use('/franchise-projects', require('./franchiseProjects.routes'));
  router.use('/franchise-analytics', require('./franchiseAnalytics.routes'));
  router.use('/franchise-evidence', require('./franchiseEvidence.routes'));
  router.use('/franchise-university', require('./franchiseUniversity.routes'));
  router.use('/franchise-surveys', require('./franchiseSurveys.routes'));
  router.use('/franchise-journeys', require('./franchiseJourneys.routes'));
  router.use('/franchise-terms', require('./franchiseTerms.routes'));
  router.use('/franchise-directory', require('./franchiseDirectory.routes'));
  router.use('/franchise-units', require('./franchiseUnits.routes'));
router.use('/store-closings', require('./storeClosings.routes'));
router.use('/units-bi', require('./unitsBi.routes'));
router.use('/audit', auditRoutes);
router.use('/export', exportRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
