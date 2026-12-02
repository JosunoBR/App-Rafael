import type { User } from '../shared/types';
import type { ActiveNavTab } from '../shared/permissions';
import type { FranchiseNavTab } from '../shared/franchiseModules';
import { AnnouncementsPage } from '../modules/franchises/pages/AnnouncementsPage';
import { AnnouncementInboxPage } from '../modules/franchises/pages/AnnouncementInboxPage';
import { ChecklistsPage } from '../modules/franchises/pages/ChecklistsPage';
import { PurchasesPage } from '../modules/franchises/pages/PurchasesPage';
import { FranchiseAgendaPage } from '../modules/franchises/pages/FranchiseAgendaPage';
import { FranchiseProjectsPage } from '../modules/franchises/pages/FranchiseProjectsPage';
import { FranchiseAnalyticsPage } from '../modules/franchises/pages/FranchiseAnalyticsPage';
import { FranchiseUniversityPage } from '../modules/franchises/pages/FranchiseUniversityPage';
import { FranchiseSurveyPage } from '../modules/franchises/pages/FranchiseSurveyPage';
import { FranchiseJourneysPage } from '../modules/franchises/pages/FranchiseJourneysPage';
import { FranchiseTermsPage } from '../modules/franchises/pages/FranchiseTermsPage';
import { FranchiseDirectoryPage } from '../modules/franchises/pages/FranchiseDirectoryPage';
import { FranchiseUnitsPage } from '../modules/franchises/pages/FranchiseUnitsPage';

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
