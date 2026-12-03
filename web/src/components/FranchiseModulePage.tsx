import { lazy } from 'react';
import type { User } from '../shared/types';
import type { ActiveNavTab } from '../shared/permissions';
import type { FranchiseNavTab } from '../shared/franchiseModules';

// Cada modulo de Franquias e um chunk proprio: lojas costumam ter permissao
// para 1-3 dos 13 modulos e nao precisam baixar os demais.
const AnnouncementsPage = lazy(() => import('../modules/franchises/pages/AnnouncementsPage').then(m => ({ default: m.AnnouncementsPage })));
const AnnouncementInboxPage = lazy(() => import('../modules/franchises/pages/AnnouncementInboxPage').then(m => ({ default: m.AnnouncementInboxPage })));
const ChecklistsPage = lazy(() => import('../modules/franchises/pages/ChecklistsPage').then(m => ({ default: m.ChecklistsPage })));
const PurchasesPage = lazy(() => import('../modules/franchises/pages/PurchasesPage').then(m => ({ default: m.PurchasesPage })));
const FranchiseAgendaPage = lazy(() => import('../modules/franchises/pages/FranchiseAgendaPage').then(m => ({ default: m.FranchiseAgendaPage })));
const FranchiseProjectsPage = lazy(() => import('../modules/franchises/pages/FranchiseProjectsPage').then(m => ({ default: m.FranchiseProjectsPage })));
const FranchiseAnalyticsPage = lazy(() => import('../modules/franchises/pages/FranchiseAnalyticsPage').then(m => ({ default: m.FranchiseAnalyticsPage })));
const FranchiseUniversityPage = lazy(() => import('../modules/franchises/pages/FranchiseUniversityPage').then(m => ({ default: m.FranchiseUniversityPage })));
const FranchiseSurveyPage = lazy(() => import('../modules/franchises/pages/FranchiseSurveyPage').then(m => ({ default: m.FranchiseSurveyPage })));
const FranchiseJourneysPage = lazy(() => import('../modules/franchises/pages/FranchiseJourneysPage').then(m => ({ default: m.FranchiseJourneysPage })));
const FranchiseTermsPage = lazy(() => import('../modules/franchises/pages/FranchiseTermsPage').then(m => ({ default: m.FranchiseTermsPage })));
const FranchiseDirectoryPage = lazy(() => import('../modules/franchises/pages/FranchiseDirectoryPage').then(m => ({ default: m.FranchiseDirectoryPage })));
const FranchiseUnitsPage = lazy(() => import('../modules/franchises/pages/FranchiseUnitsPage').then(m => ({ default: m.FranchiseUnitsPage })));

type Props = { tab: FranchiseNavTab; onSelectNav: (tab: ActiveNavTab) => void; currentUser: User };

export function FranchiseModulePage({ tab, onSelectNav, currentUser }: Props) {
  if (tab === 'franchise_announcements') {
    const manager = currentUser.id === 'usr_root' ||
      (currentUser.role !== 'unidade' && currentUser.permissions?.['franchise:announcements:manage'] !== false &&
        (currentUser.role === 'diretoria' || currentUser.role === 'faturamento' || currentUser.permissions?.['franchise:announcements:manage'] === true));
    return manager ? <AnnouncementsPage /> : <AnnouncementInboxPage />;
  }
  if (tab === 'franchise_checklists') return <ChecklistsPage currentUser={currentUser} />;
  if (tab === 'franchise_purchases') return <PurchasesPage currentUser={currentUser} />;
  if (tab === 'franchise_agenda') return <FranchiseAgendaPage currentUser={currentUser} />;
  if (tab === 'franchise_implementation') return <FranchiseProjectsPage currentUser={currentUser} />;
  if (tab === 'franchise_analytics') return <FranchiseAnalyticsPage />;
  if (tab === 'franchise_university') return <FranchiseUniversityPage currentUser={currentUser} />;
  if (tab === 'franchise_nes' || tab === 'franchise_nps') return <FranchiseSurveyPage survey={tab === 'franchise_nes' ? 'nes' : 'nps'} currentUser={currentUser} />;
  if (tab === 'franchise_journey') return <FranchiseJourneysPage currentUser={currentUser} />;
  if (tab === 'franchise_lgpd') return <FranchiseTermsPage currentUser={currentUser} />;
  if (tab === 'franchise_documents') return <FranchiseDirectoryPage currentUser={currentUser} onSelectNav={onSelectNav} />;
  if (tab === 'franchise_units') return <FranchiseUnitsPage currentUser={currentUser} onSelectNav={onSelectNav} />;
  return null;
}
