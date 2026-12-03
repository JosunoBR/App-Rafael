import { lazy } from 'react';

/**
 * Registro de telas carregadas sob demanda.
 *
 * Motivo: hoje o app entrega um unico bundle de ~4,7 MB. Cada destino de
 * navegacao (item de menu OU de submenu) e um ramo independente em App.tsx,
 * entao cada um pode virar um chunk proprio. Este arquivo e o unico lugar
 * onde o mapeamento destino -> arquivo existe; App.tsx apenas importa os
 * componentes daqui e o Sidebar usa `preloadNav` para adiantar o download
 * quando o usuario passa o mouse/foca o item.
 *
 * Referencia: docs/OTIMIZACAO_ENTREGA_ASSETS_2026-12-03.md
 */

// ---------------------------------------------------------------------------
// Shell / navegacao principal
// ---------------------------------------------------------------------------
const loadHomePage = () => import('../components/HomePage');
export const HomePage = lazy(() => loadHomePage().then(m => ({ default: m.HomePage })));

// ---------------------------------------------------------------------------
// Pedidos (tela completa: stepper + cabecalho + itens + fiscal)
// ---------------------------------------------------------------------------
const loadOrderPipelineStepper = () => import('../components/OrderPipelineStepper');
const loadOrderHeaderForm = () => import('../components/OrderHeaderForm');
const loadOrderFiscalCard = () => import('../components/OrderFiscalCard');
const loadOrderItemsTable = () => import('../components/OrderItemsTable');
const loadOrderFiscalAdjustmentCard = () => import('../components/OrderFiscalAdjustmentCard');

export const OrderPipelineStepper = lazy(() => loadOrderPipelineStepper().then(m => ({ default: m.OrderPipelineStepper })));
export const OrderHeaderForm = lazy(() => loadOrderHeaderForm().then(m => ({ default: m.OrderHeaderForm })));
export const OrderFiscalCard = lazy(() => loadOrderFiscalCard().then(m => ({ default: m.OrderFiscalCard })));
export const OrderItemsTable = lazy(() => loadOrderItemsTable().then(m => ({ default: m.OrderItemsTable })));
export const OrderFiscalAdjustmentCard = lazy(() => loadOrderFiscalAdjustmentCard().then(m => ({ default: m.OrderFiscalAdjustmentCard })));

// ---------------------------------------------------------------------------
// Estoque, separacao e catalogo
// ---------------------------------------------------------------------------
const loadCentralStockPage = () => import('../components/CentralStockPage');
const loadSeparationPage = () => import('../components/SeparationPage');
const loadSeparationHistoryPage = () => import('../components/SeparationHistoryPage');
const loadProductsCatalogPage = () => import('../components/ProductsCatalogPage');
const loadSuppliersPage = () => import('../components/SuppliersPage');

export const CentralStockPage = lazy(() => loadCentralStockPage().then(m => ({ default: m.CentralStockPage })));
export const SeparationPage = lazy(() => loadSeparationPage().then(m => ({ default: m.SeparationPage })));
export const SeparationHistoryPage = lazy(() => loadSeparationHistoryPage().then(m => ({ default: m.SeparationHistoryPage })));
export const ProductsCatalogPage = lazy(() => loadProductsCatalogPage().then(m => ({ default: m.ProductsCatalogPage })));
export const SuppliersPage = lazy(() => loadSuppliersPage().then(m => ({ default: m.SuppliersPage })));

// ---------------------------------------------------------------------------
// BI e financeiro
// ---------------------------------------------------------------------------
const loadDashboardView = () => import('../components/DashboardView');
const loadProductMovementsBI = () => import('../components/ProductMovementsBI');
const loadFinancialBoletosPage = () => import('../components/FinancialBoletosPage');

export const DashboardView = lazy(() => loadDashboardView().then(m => ({ default: m.DashboardView })));
export const ProductMovementsBI = lazy(() => loadProductMovementsBI().then(m => ({ default: m.ProductMovementsBI })));
export const FinancialBoletosPage = lazy(() => loadFinancialBoletosPage().then(m => ({ default: m.FinancialBoletosPage })));

// ---------------------------------------------------------------------------
// Historicos, fiscal e usuarios
// ---------------------------------------------------------------------------
const loadOrderHistoryPage = () => import('../components/OrderHistoryPage');
const loadFiscalSettingsPage = () => import('../components/FiscalSettingsPage');
const loadUsersPage = () => import('../components/UsersPage');

export const OrderHistoryPage = lazy(() => loadOrderHistoryPage().then(m => ({ default: m.OrderHistoryPage })));
export const FiscalSettingsPage = lazy(() => loadFiscalSettingsPage().then(m => ({ default: m.FiscalSettingsPage })));
export const UsersPage = lazy(() => loadUsersPage().then(m => ({ default: m.UsersPage })));

// ---------------------------------------------------------------------------
// Portal da loja
// ---------------------------------------------------------------------------
const loadStorePortalPage = () => import('../modules/storePortal/pages/StorePortalPage');
const loadStoreNearExpiryPage = () => import('../modules/storePortal/pages/StoreNearExpiryPage');

export const StorePortalPage = lazy(() => loadStorePortalPage().then(m => ({ default: m.StorePortalPage })));
export const StoreNearExpiryPage = lazy(() => loadStoreNearExpiryPage().then(m => ({ default: m.StoreNearExpiryPage })));

// ---------------------------------------------------------------------------
// Submenu Units / Franquias
// ---------------------------------------------------------------------------
const loadUnitsManagementPage = () => import('../modules/unitsManagement/pages/UnitsManagementPage');
const loadUnitsCalendarPage = () => import('../modules/unitsManagement/pages/UnitsCalendarPage');
const loadStoresCashPage = () => import('../modules/unitsManagement/pages/StoresCashPage');
const loadStoresBiPage = () => import('../modules/unitsManagement/pages/StoresBiPage');
const loadStoresHistoryPage = () => import('../modules/unitsManagement/pages/StoresHistoryPage');
const loadGoalsExecutivePage = () => import('../modules/goalsExecutive/pages/GoalsExecutivePage');
const loadFranchiseModulePage = () => import('../components/FranchiseModulePage');

export const UnitsManagementPage = lazy(() => loadUnitsManagementPage().then(m => ({ default: m.UnitsManagementPage })));
export const UnitsCalendarPage = lazy(() => loadUnitsCalendarPage().then(m => ({ default: m.UnitsCalendarPage })));
export const StoresCashPage = lazy(() => loadStoresCashPage().then(m => ({ default: m.StoresCashPage })));
export const StoresBiPage = lazy(() => loadStoresBiPage().then(m => ({ default: m.StoresBiPage })));
export const StoresHistoryPage = lazy(() => loadStoresHistoryPage().then(m => ({ default: m.StoresHistoryPage })));
export const GoalsExecutivePage = lazy(() => loadGoalsExecutivePage().then(m => ({ default: m.GoalsExecutivePage })));
export const FranchiseModulePage = lazy(() => loadFranchiseModulePage().then(m => ({ default: m.FranchiseModulePage })));

// ---------------------------------------------------------------------------
// Modais (carregados na primeira abertura de cada um)
// ---------------------------------------------------------------------------
const loadFiscalPanelModal = () => import('../components/FiscalPanelModal');
const loadSeparationMatrixModal = () => import('../components/SeparationMatrixModal');
const loadSupplierModal = () => import('../components/SupplierModal');
const loadOrderImportModal = () => import('../modules/excelImporter/OrderImportModal');
const loadReceiptConfirmationModal = () => import('../components/ReceiptConfirmationModal');
const loadRescheduleDeliveryModal = () => import('../components/RescheduleDeliveryModal');
const loadDeleteOrderConfirmModal = () => import('../components/DeleteOrderConfirmModal');
const loadOrderAuditModal = () => import('../components/OrderAuditModal');
const loadOrderTrashModal = () => import('../components/OrderTrashModal');
const loadOrderConflictResolutionModal = () => import('../components/OrderConflictResolutionModal');
const loadOrderRollbackModal = () => import('../components/OrderRollbackModal');
const loadCorrectReceiptInvoiceModal = () => import('../modules/orders/components/CorrectReceiptInvoiceModal');

export const FiscalPanelModal = lazy(() => loadFiscalPanelModal().then(m => ({ default: m.FiscalPanelModal })));
export const SeparationMatrixModal = lazy(() => loadSeparationMatrixModal().then(m => ({ default: m.SeparationMatrixModal })));
export const SupplierModal = lazy(() => loadSupplierModal().then(m => ({ default: m.SupplierModal })));
export const OrderImportModal = lazy(() => loadOrderImportModal().then(m => ({ default: m.OrderImportModal })));
export const ReceiptConfirmationModal = lazy(() => loadReceiptConfirmationModal().then(m => ({ default: m.ReceiptConfirmationModal })));
export const RescheduleDeliveryModal = lazy(() => loadRescheduleDeliveryModal().then(m => ({ default: m.RescheduleDeliveryModal })));
export const DeleteOrderConfirmModal = lazy(() => loadDeleteOrderConfirmModal().then(m => ({ default: m.DeleteOrderConfirmModal })));
export const OrderAuditModal = lazy(() => loadOrderAuditModal().then(m => ({ default: m.OrderAuditModal })));
export const OrderTrashModal = lazy(() => loadOrderTrashModal().then(m => ({ default: m.OrderTrashModal })));
export const OrderConflictResolutionModal = lazy(() => loadOrderConflictResolutionModal().then(m => ({ default: m.OrderConflictResolutionModal })));
export const OrderRollbackModal = lazy(() => loadOrderRollbackModal().then(m => ({ default: m.OrderRollbackModal })));
export const CorrectReceiptInvoiceModal = lazy(() => loadCorrectReceiptInvoiceModal().then(m => ({ default: m.CorrectReceiptInvoiceModal })));

// ---------------------------------------------------------------------------
// Prefetch: adianta o download quando o usuario demonstra intencao
// ---------------------------------------------------------------------------

/**
 * Carregadores por destino de navegacao. Usado pelo Sidebar em mouseenter/focus
 * para que o chunk normalmente ja esteja em cache quando o clique acontece.
 * Falhas sao silenciosas: o carregamento real acontece no clique.
 */
const PRELOADERS: Record<string, () => Promise<unknown> | undefined> = {
  home: loadHomePage,
  orders: () => Promise.all([
    loadOrderPipelineStepper(),
    loadOrderHeaderForm(),
    loadOrderFiscalCard(),
    loadOrderItemsTable(),
    loadOrderFiscalAdjustmentCard(),
  ]),
  stock: loadCentralStockPage,
  separation: loadSeparationPage,
  separationHistory: loadSeparationHistoryPage,
  products: loadProductsCatalogPage,
  suppliers: loadSuppliersPage,
  dashboard: loadDashboardView,
  bi_products: loadProductMovementsBI,
  financial: loadFinancialBoletosPage,
  history: loadOrderHistoryPage,
  fiscal: loadFiscalSettingsPage,
  users: loadUsersPage,
  store_portal: loadStorePortalPage,
  near_expiry: loadStoreNearExpiryPage,
  units: loadUnitsManagementPage,
  units_calendar: loadUnitsCalendarPage,
  units_cash: loadStoresCashPage,
  units_bi: loadStoresBiPage,
  units_history: loadStoresHistoryPage,
  goals: loadGoalsExecutivePage,
};

/** Destinos de Franquias compartilham o mesmo agregador. */
export function preloadNav(tab: string): void {
  const loader = PRELOADERS[tab] || (tab.startsWith('franchise') ? loadFranchiseModulePage : undefined);
  if (!loader) return;
  void Promise.resolve(loader()).catch(() => {
    // Prefetch e oportunista: se falhar, o clique carrega normalmente.
  });
}
