import React, { useState } from 'react';
import {
  Home,
  ShoppingCart,
  PackageCheck,
  BarChart3,
  Building2,
  FolderOpen,
  Settings,
  Sun,
  Moon,
  ShoppingBag,
  ChevronRight,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Users as UsersIcon,
  Boxes,
  CreditCard,
  Warehouse,
  TrendingUp,
  Store,
  Target,
  FileSpreadsheet,
  Banknote,
  CalendarClock
} from 'lucide-react';
import { FRANCHISE_MODULES, isFranchiseNavTab } from '../shared/franchiseModules';
import { PurchaseOrder, User, UserRole } from '../shared/types';
import { canAccessTab, ActiveNavTab } from '../shared/permissions';
import { preloadNav } from '../routes/lazyDestinations';
import { BRAND_LOGO_URL } from '../shared/brand';

export type { ActiveNavTab };

interface SidebarProps {
  order: PurchaseOrder;
  activeNav: ActiveNavTab;
  onSelectNav: (tab: ActiveNavTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  currentUser?: User;
  onLogout?: () => void;
  hasActiveDraft?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  order: _order,
  activeNav,
  onSelectNav,
  isDark,
  onToggleTheme,
  currentUser,
  onLogout,
  hasActiveDraft
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mega12_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [isBiMenuOpen, setIsBiMenuOpen] = useState<boolean>(false);
  const isBiActive = activeNav === 'dashboard' || activeNav === 'bi_products';

  const [isUnitsMenuOpen, setIsUnitsMenuOpen] = useState<boolean>(false);
  const [isFranchiseMenuOpen, setIsFranchiseMenuOpen] = useState<boolean>(false);
  const isUnitsActive = activeNav === 'units_calendar' || activeNav === 'units' || activeNav === 'units_cash' || activeNav === 'goals' || activeNav === 'units_bi' || activeNav === 'units_history';

  const toggleCollapsed = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('mega12_sidebar_collapsed', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const userRole: UserRole = currentUser?.role || 'diretoria';

  // Configuração de visibilidade estrita por perfil (RBAC: Diretoria, Comprador, Depósito, Separação)
  const canAccessHome = canAccessTab(currentUser, 'home');
  const canAccessOrders = canAccessTab(currentUser, 'orders');
  const canAccessStock = canAccessTab(currentUser, 'stock');
  const canAccessSeparation = canAccessTab(currentUser, 'separation');
  const canAccessFinancial = canAccessTab(currentUser, 'financial');
  const canAccessDashboard = canAccessTab(currentUser, 'dashboard');
  const canAccessBiProducts = canAccessTab(currentUser, 'bi_products');
  const canAccessHistory = canAccessTab(currentUser, 'history');
  const canAccessSeparationHistory = canAccessTab(currentUser, 'separationHistory');
  const canAccessProducts = canAccessTab(currentUser, 'products');
  const canAccessSuppliers = canAccessTab(currentUser, 'suppliers');
  const canAccessFiscal = canAccessTab(currentUser, 'fiscal');
  const canAccessUsers = canAccessTab(currentUser, 'users');
  const canAccessStorePortal = canAccessTab(currentUser, 'store_portal');
  const canAccessUnits = canAccessTab(currentUser, 'units');
  const canAccessCalendar = canAccessTab(currentUser, 'units_calendar');
  const canAccessUnitsCash = canAccessTab(currentUser, 'units_cash');
  const canAccessUnitsBi = canAccessTab(currentUser, 'units_bi');
  const canAccessUnitsHistory = canAccessTab(currentUser, 'units_history');
  const canAccessGoals = canAccessTab(currentUser, 'goals');
  const canAccessNearExpiry = canAccessTab(currentUser, 'near_expiry');
  const canAccessFranchises = userRole !== 'unidade' && canAccessTab(currentUser, FRANCHISE_MODULES[0].id);

  const getRoleLabel = (role: UserRole) => {
    switch (role) {
      case 'diretoria': return 'Diretoria';
      case 'comprador': return 'Comprador';
      case 'deposito': return 'Depósito & CD';
      case 'separacao': return 'Separação & Doca';
      case 'unidade': return 'Unidade (Loja)';
      default: return 'Usuário';
    }
  };

  const getRoleBadgeStyle = (role: UserRole) => {
    switch (role) {
      case 'diretoria': return 'bg-amber-500/15 text-amber-500 border-amber-500/30';
      case 'comprador': return 'bg-purple-500/15 text-purple-500 border-purple-500/30';
      case 'deposito': return 'bg-blue-500/15 text-blue-500 border-blue-500/30';
      case 'separacao': return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30';
      case 'unidade': return 'bg-teal-500/15 text-teal-500 border-teal-500/30';
      default: return 'bg-slate-500/15 text-slate-500 border-slate-500/30';
    }
  };

  const renderItem = (
    id: ActiveNavTab,
    label: string,
    icon: React.ReactNode,
    isActive: boolean,
    badge?: React.ReactNode,
    showDraftDot?: boolean
  ) => {
    if (isCollapsed) {
      return (
        <button
          key={id}
          onMouseEnter={() => preloadNav(id)}
          onFocus={() => preloadNav(id)}
          onClick={() => onSelectNav(id)}
          className={`w-11 h-11 mx-auto rounded-xl flex items-center justify-center transition-all relative cursor-pointer group ${isActive
            ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          title={label}
        >
          {icon}
          {showDraftDot && !isActive && (
            <span
              className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900 animate-pulse"
              title="Rascunho em andamento"
            />
          )}
        </button>
      );
    }

    return (
      <button
        key={id}
        onMouseEnter={() => preloadNav(id)}
        onFocus={() => preloadNav(id)}
        onClick={() => onSelectNav(id)}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${isActive
          ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/25'
          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
          }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0">{icon}</span>
          <span className="truncate">{label}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {badge}
          {isActive && <ChevronRight className="w-3.5 h-3.5 opacity-80" />}
        </div>
      </button>
    );
  };

  return (
    <aside
      className={`${isCollapsed ? 'w-[72px]' : 'w-64'
        } bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 flex flex-col justify-between shrink-0 h-screen sticky top-0 transition-all duration-300 ease-in-out z-30 select-none overflow-x-hidden overflow-y-auto`}
    >

      {/* 1. Topo: Brand & Botão de Recolher/Expandir */}
      <div>
        <div className={`p-3.5 border-b border-slate-200/80 dark:border-slate-800 ${isCollapsed ? 'flex flex-col items-center gap-2' : 'flex items-center justify-between'}`}>
          <div
            onClick={isCollapsed ? toggleCollapsed : undefined}
            className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'cursor-pointer' : ''}`}
            title={isCollapsed ? 'Expandir menu lateral' : undefined}
          >
            <div className="w-10 h-10 rounded-xl overflow-hidden shadow-md shadow-emerald-950/20 shrink-0 transition-transform hover:scale-105 flex items-center justify-center bg-slate-950/80 p-0.5 border border-emerald-500/30">
              <img
                src={BRAND_LOGO_URL}
                alt="Logo Rede Mega 12"
                className="w-full h-full object-contain rounded-lg"
              />
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <h1 className="text-base font-black text-slate-900 dark:text-white tracking-tight leading-none truncate">
                  Mega 12 <span className="text-emerald-600 dark:text-emerald-400 font-medium">{userRole === 'unidade' ? (currentUser?.nome || 'Loja') : 'Matriz'}</span>
                </h1>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                    {userRole === 'unidade' ? 'Terminal Unidade' : 'SQLite Ativo'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={toggleCollapsed}
            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            title={isCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral (Expandir espaço)'}
            aria-label={isCollapsed ? 'Expandir menu' : 'Recolher menu'}
          >
            {isCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* 2. Menu de Navegação Estruturado em 3 Pilares Lógicos */}
        <div className={`space-y-3 ${isCollapsed ? 'p-2' : 'p-3'}`}>

          {/* GRUPO 1: OPERAÇÃO CENTRAL */}
          <div className="space-y-1">
            {!isCollapsed ? (
              <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {userRole === 'unidade' ? 'Terminal da Loja' : 'Operação Central'}
              </div>
            ) : (
              <div className="h-px bg-slate-200/80 dark:bg-slate-800 my-1 mx-2" />
            )}

            {/* Painel da Loja (Unidade) */}
            {canAccessStorePortal && renderItem(
              'store_portal',
              'Painel da Loja',
              <Store className={`w-4 h-4 ${activeNav === 'store_portal' ? 'text-white' : 'text-teal-500'}`} />,
              activeNav === 'store_portal'
            )}

            {/* Validade Próxima (Controle de Validades das Lojas) */}
            {canAccessNearExpiry && renderItem(
              'near_expiry',
              'Validade próxima',
              <CalendarClock className={`w-4 h-4 ${activeNav === 'near_expiry' ? 'text-white' : 'text-amber-500'}`} />,
              activeNav === 'near_expiry'
            )}

            {/* Início */}
            {canAccessHome && renderItem(
              'home',
              'Início',
              <Home className={`w-4 h-4 ${activeNav === 'home' ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />,
              activeNav === 'home'
            )}

            {/* Pedido */}
            {canAccessOrders && renderItem(
              'orders',
              'Pedido',
              <ShoppingCart className={`w-4 h-4 ${activeNav === 'orders' ? 'text-white' : 'text-emerald-500'}`} />,
              activeNav === 'orders',
              hasActiveDraft && activeNav !== 'orders' ? (
                <span className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-amber-500 text-slate-950 uppercase tracking-tight animate-pulse" title="Rascunho em andamento">
                  Rascunho
                </span>
              ) : null,
              Boolean(hasActiveDraft)
            )}

            {/* Separação e Distribuição por Lojas */}
            {canAccessSeparation && renderItem(
              'separation',
              userRole === 'separacao'
                ? 'Conferência & Doca'
                : 'Distribuição',
              userRole === 'separacao' ? (
                <PackageCheck className={`w-4 h-4 ${activeNav === 'separation' ? 'text-white' : 'text-purple-500'}`} />
              ) : (
                <Boxes className={`w-4 h-4 ${activeNav === 'separation' ? 'text-white' : 'text-blue-500'}`} />
              ),
              activeNav === 'separation'
            )}

            {/* Depósito */}
            {canAccessStock && renderItem(
              'stock',
              'Depósito',
              <Warehouse className={`w-4 h-4 ${activeNav === 'stock' ? 'text-white' : 'text-emerald-500'}`} />,
              activeNav === 'stock'
            )}
          </div>

          {/* GRUPO 2: GESTÃO & INTELIGÊNCIA */}
          {(canAccessFinancial || canAccessDashboard || canAccessBiProducts || canAccessHistory || canAccessSeparationHistory || canAccessFranchises) && (
            <div className="space-y-1">
              {!isCollapsed ? (
                <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Gestão & Inteligência
                </div>
              ) : (
                <div className="h-px bg-slate-200/80 dark:bg-slate-800 my-1 mx-2" />
              )}

              {/* Histórico de Pedidos */}
              {canAccessHistory && renderItem(
                'history',
                'Histórico de Pedidos',
                <FolderOpen className={`w-4 h-4 ${activeNav === 'history' ? 'text-white' : 'text-amber-500'}`} />,
                activeNav === 'history'
              )}

              {/* Financeiro */}
              {canAccessFinancial && renderItem(
                'financial',
                'Financeiro',
                <CreditCard className={`w-4 h-4 ${activeNav === 'financial' ? 'text-white' : 'text-amber-500'}`} />,
                activeNav === 'financial'
              )}

              {/* Unidades & Submenus (Conferência, Caixa, Metas, BI, Histórico) */}
              {(canAccessUnits || canAccessGoals || canAccessUnitsBi || canAccessUnitsHistory || canAccessUnitsCash) && (
                isCollapsed ? (
                  <button
                    key="units_collapsed"
                    onClick={() => {
                      const availableTabs: ActiveNavTab[] = [];
                      if (canAccessUnits) availableTabs.push('units');
                      if (canAccessCalendar) availableTabs.push('units_calendar');
                      if (canAccessUnitsCash) availableTabs.push('units_cash');
                      if (canAccessGoals) availableTabs.push('goals');
                      if (canAccessUnitsBi) availableTabs.push('units_bi');
                      if (canAccessUnitsHistory) availableTabs.push('units_history');

                      if (availableTabs.length === 0) return;
                      const currentIndex = availableTabs.indexOf(activeNav);
                      const nextIndex = (currentIndex + 1) % availableTabs.length;
                      onSelectNav(availableTabs[nextIndex] || 'units');
                    }}
                    className={`w-11 h-11 mx-auto rounded-xl flex items-center justify-center transition-all relative cursor-pointer group ${isUnitsActive
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    title="Unidades (Conferência, Calendário, Caixa, Metas, BI e Histórico)"
                  >
                    {activeNav === 'units_calendar' ? (<CalendarClock className="w-4 h-4" />) : activeNav === 'units_cash' ? (
                      <Banknote className="w-4 h-4" />
                    ) : activeNav === 'goals' ? (
                      <Target className="w-4 h-4" />
                    ) : activeNav === 'units_bi' ? (
                      <TrendingUp className="w-4 h-4" />
                    ) : activeNav === 'units_history' ? (
                      <FileSpreadsheet className="w-4 h-4" />
                    ) : (
                      <Building2 className="w-4 h-4" />
                    )}
                  </button>
                ) : (
                  (canAccessCalendar || canAccessGoals || canAccessUnitsBi || canAccessUnitsHistory || canAccessUnitsCash) ? (
                    // Menu com Submenu para Perfis com múltiplos módulos de Unidades (Diretoria, Root e Financeiro)
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setIsUnitsMenuOpen(prev => !prev)}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${isUnitsActive
                          ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-white border border-slate-200/80 dark:border-slate-700/60'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                          }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Building2 className={`w-4 h-4 shrink-0 ${isUnitsActive ? 'text-amber-500' : 'text-slate-500 dark:text-slate-400'}`} />
                          <span className="truncate">Unidades</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 text-slate-400">
                          {isUnitsMenuOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                      </button>

                      {/* Submenu Expandido */}
                      {isUnitsMenuOpen && (
                        <div className="pl-3 pr-1 py-1 space-y-1 border-l-2 border-amber-500/30 dark:border-amber-500/20 ml-4 animate-in fade-in duration-150">
                          {/* 1. Conferência */}
                          {canAccessUnits && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('units')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'units'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Building2 className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'units' ? 'text-white' : 'text-amber-500'}`} />
                                <span className="truncate">Conferência</span>
                              </div>
                              {activeNav === 'units' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}

                          {canAccessCalendar && <button type="button" onClick={() => onSelectNav('units_calendar')} className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'units_calendar' ? 'bg-emerald-600 text-white shadow-xs font-bold' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60'}`}><span className="flex items-center gap-2"><CalendarClock className="w-3.5 h-3.5" />Calendário</span>{activeNav === 'units_calendar' && <ChevronRight className="w-3 h-3" />}</button>}
                          {/* 2. Caixa */}
                          {canAccessUnitsCash && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('units_cash')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'units_cash'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Banknote className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'units_cash' ? 'text-white' : 'text-emerald-500'}`} />
                                <span className="truncate">Caixa</span>
                              </div>
                              {activeNav === 'units_cash' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}

                          {/* 3. Metas */}
                          {canAccessGoals && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('goals')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'goals'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Target className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'goals' ? 'text-white' : 'text-amber-500'}`} />
                                <span className="truncate">Metas</span>
                              </div>
                              {activeNav === 'goals' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}

                          {/* 4. Bi */}
                          {canAccessUnitsBi && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('units_bi')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'units_bi'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <TrendingUp className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'units_bi' ? 'text-white' : 'text-emerald-500'}`} />
                                <span className="truncate">Bi</span>
                              </div>
                              {activeNav === 'units_bi' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}

                          {/* 5. Histórico */}
                          {canAccessUnitsHistory && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('units_history')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'units_history'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileSpreadsheet className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'units_history' ? 'text-white' : 'text-indigo-400'}`} />
                                <span className="truncate">Histórico</span>
                              </div>
                              {activeNav === 'units_history' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    // Item individual direto para outros perfis
                    renderItem(
                      'units',
                      'Unidades',
                      <Building2 className={`w-4 h-4 ${activeNav === 'units' ? 'text-white' : 'text-amber-500'}`} />,
                      activeNav === 'units'
                    )
                  )
                )
              )}

              {canAccessFranchises && (
                <div className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={isFranchiseMenuOpen && !isCollapsed}
                    aria-controls="franchise-submenu"
                    onClick={() => {
                      if (isCollapsed) toggleCollapsed();
                      setIsFranchiseMenuOpen(open => !open);
                    }}
                    title={isCollapsed ? 'Mega 12 · Franquias' : undefined}
                    className={`flex items-center px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${isCollapsed ? 'w-11 h-11 mx-auto justify-center' : 'w-full justify-between'} ${isFranchiseNavTab(activeNav) ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-white border border-slate-200/80 dark:border-slate-700/60' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'}`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <img src={BRAND_LOGO_URL} alt="" className="h-5 w-5 shrink-0 rounded object-contain" />
                      {!isCollapsed && <span className="truncate">Mega 12 · Franquias</span>}
                    </span>
                    {!isCollapsed && (isFranchiseMenuOpen ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />)}
                  </button>
                  {isFranchiseMenuOpen && !isCollapsed && (
                    <div id="franchise-submenu" className="ml-4 space-y-1 border-l-2 border-emerald-500/30 py-1 pl-3 pr-1 dark:border-emerald-500/20">
                      {FRANCHISE_MODULES.map(module => (
                        <button
                          key={module.id}
                          type="button"
                          onClick={() => onSelectNav(module.id)}
                          aria-current={activeNav === module.id ? 'page' : undefined}
                          title={module.label}
                          className={`w-full rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${activeNav === module.id ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-white'}`}
                        >
                          {module.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Dashboard & BI com Submenu ou Item Direto */}
              {(canAccessDashboard || canAccessBiProducts) && (
                isCollapsed ? (
                  <button
                    key="bi_collapsed"
                    onClick={() => {
                      if (canAccessDashboard && canAccessBiProducts) {
                        if (activeNav === 'dashboard') {
                          onSelectNav('bi_products');
                        } else if (activeNav === 'bi_products') {
                          onSelectNav('dashboard');
                        } else {
                          onSelectNav('dashboard');
                        }
                      } else if (canAccessBiProducts) {
                        onSelectNav('bi_products');
                      } else {
                        onSelectNav('dashboard');
                      }
                    }}
                    className={`w-11 h-11 mx-auto rounded-xl flex items-center justify-center transition-all relative cursor-pointer group ${isBiActive
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    title={
                      canAccessDashboard && canAccessBiProducts
                        ? (activeNav === 'bi_products'
                          ? 'BI Produtos & Lojas (Clique para alternar para Financeiro)'
                          : 'BI Financeiro (Clique para alternar para Produtos)')
                        : (canAccessBiProducts ? 'BI Produtos & Lojas' : 'BI Financeiro')
                    }
                  >
                    {canAccessDashboard ? <BarChart3 className="w-4 h-4" /> : <Boxes className="w-4 h-4" />}
                  </button>
                ) : (
                  canAccessDashboard && canAccessBiProducts ? (
                    // Menu com Submenu para Diretoria (que possui ambos os BIs)
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setIsBiMenuOpen(prev => !prev)}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${isBiActive
                          ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-white border border-slate-200/80 dark:border-slate-700/60'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                          }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <BarChart3 className={`w-4 h-4 shrink-0 ${isBiActive ? 'text-emerald-500' : 'text-slate-500 dark:text-slate-400'}`} />
                          <span className="truncate">Dashboard & BI</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 text-slate-400">
                          {isBiMenuOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                      </button>

                      {/* Submenu Expandido */}
                      {isBiMenuOpen && (
                        <div className="pl-3 pr-1 py-1 space-y-1 border-l-2 border-emerald-500/30 dark:border-emerald-500/20 ml-4 animate-in fade-in duration-150">
                          {canAccessDashboard && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('dashboard')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'dashboard'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <TrendingUp className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'dashboard' ? 'text-white' : 'text-emerald-500'}`} />
                                <span className="truncate">BI Financeiro</span>
                              </div>
                              {activeNav === 'dashboard' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}

                          {canAccessBiProducts && (
                            <button
                              type="button"
                              onClick={() => onSelectNav('bi_products')}
                              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${activeNav === 'bi_products'
                                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Boxes className={`w-3.5 h-3.5 shrink-0 ${activeNav === 'bi_products' ? 'text-white' : 'text-teal-400'}`} />
                                <span className="truncate">BI Produtos & Lojas</span>
                              </div>
                              {activeNav === 'bi_products' && <ChevronRight className="w-3 h-3 opacity-80" />}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    // Item individual direto para Comprador e Depósito (sem submenu vazio)
                    renderItem(
                      'bi_products',
                      'BI Produtos & Lojas',
                      <Boxes className={`w-4 h-4 ${activeNav === 'bi_products' ? 'text-white' : 'text-teal-400'}`} />,
                      activeNav === 'bi_products'
                    )
                  )
                )
              )}

              {/* Histórico de Separações */}
              {canAccessSeparationHistory && renderItem(
                'separationHistory',
                'Histórico Separações',
                <Boxes className={`w-4 h-4 ${activeNav === 'separationHistory' ? 'text-white' : 'text-teal-400'}`} />,
                activeNav === 'separationHistory'
              )}
            </div>
          )}

          {/* GRUPO 3: CADASTROS & SISTEMA */}
          {(canAccessProducts || canAccessSuppliers || canAccessFiscal || canAccessUsers) && (
            <div className="space-y-1">
              {!isCollapsed ? (
                <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Cadastros & Sistema
                </div>
              ) : (
                <div className="h-px bg-slate-200/80 dark:bg-slate-800 my-1 mx-2" />
              )}

              {/* Fornecedores */}
              {canAccessSuppliers && renderItem(
                'suppliers',
                'Fornecedores',
                <Building2 className={`w-4 h-4 ${activeNav === 'suppliers' ? 'text-white' : 'text-emerald-500'}`} />,
                activeNav === 'suppliers'
              )}

              {/* Catálogo */}
              {canAccessProducts && renderItem(
                'products',
                'Catálogo',
                <ShoppingBag className={`w-4 h-4 ${activeNav === 'products' ? 'text-white' : 'text-purple-400'}`} />,
                activeNav === 'products'
              )}

              {/* Gestão de Usuários (RBAC) */}
              {canAccessUsers && renderItem(
                'users',
                'Gestão de Usuários',
                <UsersIcon className={`w-4 h-4 ${activeNav === 'users' ? 'text-white' : 'text-pink-400'}`} />,
                activeNav === 'users'
              )}
              {/* Configurações */}
              {canAccessFiscal && renderItem(
                'fiscal',
                'Configurações',
                <Settings className={`w-4 h-4 ${activeNav === 'fiscal' ? 'text-white' : 'text-indigo-400'}`} />,
                activeNav === 'fiscal'
              )}
            </div>
          )}

        </div>
      </div>

      {/* 3. Rodapé da Barra Lateral: Usuário & Tema */}
      <div className={`border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 ${isCollapsed ? 'p-2 space-y-2' : 'p-3 space-y-2'}`}>

        {/* Widget do Usuário Logado */}
        {currentUser && (
          isCollapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              <div
                className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center font-extrabold text-xs shadow-xs cursor-default"
                title={`${currentUser.nome} (${getRoleLabel(currentUser.role)})`}
              >
                {currentUser.nome.charAt(0).toUpperCase()}
              </div>

              {onLogout && (
                <button
                  onClick={onLogout}
                  className="w-9 h-9 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center transition cursor-pointer"
                  title="Sair da Conta"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          ) : (
            <div className="p-2.5 rounded-2xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between shadow-2xs">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center font-extrabold text-xs shrink-0 shadow-xs">
                  {currentUser.nome.charAt(0).toUpperCase()}
                </div>
                <div className="overflow-hidden">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {(currentUser.nome || 'Usuário').replace(/\s*\([^)]*\)/g, '').trim()}
                  </div>
                  <div className={`text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-md border inline-block ${getRoleBadgeStyle(currentUser.role)}`}>
                    {getRoleLabel(currentUser.role)}
                  </div>
                </div>
              </div>

              {onLogout && (
                <button
                  onClick={onLogout}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                  title="Sair da Conta"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          )
        )}

        {/* Alternador de Tema Visual */}
        {isCollapsed ? (
          <div className="flex justify-center pt-1 border-t border-slate-200/60 dark:border-slate-800">
            <button
              onClick={onToggleTheme}
              className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer flex items-center justify-center shadow-2xs"
              title={isDark ? "Alternar para Modo Claro" : "Alternar para Modo Escuro"}
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600" />
              )}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Modo de Cor</span>
            <button
              onClick={onToggleTheme}
              className="p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer flex items-center gap-1.5 text-xs font-bold shadow-2xs"
              title="Alternar Modo Escuro / Claro"
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[10px]">Escuro</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-slate-600" />
                  <span className="text-[10px]">Claro</span>
                </>
              )}
            </button>
          </div>
        )}

      </div>

    </aside>
  );
};

