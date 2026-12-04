import { useStoreCashBalances } from '../utils/useStoreCashBalances';
import { useTableSort } from '../../../shared/useTableSort';
import { SortHeader } from '../../../shared/components/SortHeader';
import React, { useState } from 'react';
import {
  Banknote,
  Search,
  Receipt,
  Building2,
  TrendingDown,
  TrendingUp,
  FileText,
  ShieldAlert,
  X
} from 'lucide-react';
import { User } from '../../../shared/types';
import { StoreDailyExpensesModal } from '../components/StoreDailyExpensesModal';
import { formatCurrency } from '../../../utils/masks';
import { apiFetch } from '../../../utils/api';
import { businessDate } from '../../../shared/businessDate';

type CashDiscrepancy = { id: string; storeId: string; storeName: string; eventDate: string; source: string; amountCents: number; reason: string; actorId: string; createdAt: string; reversedAt: string | null; reversalReason: string | null };
type SourceSummary = { storeId: string; registered: Record<string,number>; shortages: Record<string,number>; surpluses?: Record<string,number>; net: Record<string,number> };
const SOURCE_LABELS: Record<string,string> = { dinheiro: 'Dinheiro',pixKais: 'Pix KAIS',pixStone: 'Pix Stone',pixCnpj: 'Pix CNPJ',cartaoDebito: 'Cartão débito',cartaoCredito: 'Cartão crédito' };

interface StoresCashPageProps {
  currentUser?: User;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const StoresCashPage: React.FC<StoresCashPageProps> = ({
  currentUser,
  showToast
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [inspectingStoreId, setInspectingStoreId] = useState<string | null>(null);
  const [shortageStoreId, setShortageStoreId] = useState<string | null>(null);
  const [discrepancies, setDiscrepancies] = useState<CashDiscrepancy[]>([]);
  const [sourceSummary, setSourceSummary] = useState<SourceSummary[]>([]);
  const [discrepancyError, setDiscrepancyError] = useState('');
  const [savingDiscrepancy, setSavingDiscrepancy] = useState(false);
  const [newDiscrepancy, setNewDiscrepancy] = useState({ storeId: '', eventDate: businessDate(), source: 'dinheiro', amount: '', reason: '' });
  const openShortage = (storeId: string) => {
    setNewDiscrepancy({ storeId, eventDate: businessDate(), source: 'dinheiro', amount: '', reason: '' });
    setShortageStoreId(storeId);
  };
  React.useEffect(() => {
    if (!shortageStoreId) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !savingDiscrepancy) setShortageStoreId(null); };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [shortageStoreId, savingDiscrepancy]);

  const cash = useStoreCashBalances(currentUser?.id);
  const reloadDiscrepancies = React.useCallback(async () => {
    try { const response = await apiFetch('/store-closings/cash-discrepancies'); setDiscrepancies(await response.json()); setDiscrepancyError(''); }
    catch { setDiscrepancyError('Não foi possível carregar o histórico de divergências.'); }
  }, []);
  React.useEffect(() => { void reloadDiscrepancies(); }, [reloadDiscrepancies]);
  const summaryMonth = newDiscrepancy.eventDate.slice(0, 7);
  const reloadSourceSummary = React.useCallback(async () => {
    try { const response = await apiFetch(`/store-closings/cash-discrepancies/summary?month=${summaryMonth}`); setSourceSummary(await response.json()); }
    catch { setDiscrepancyError('Não foi possível carregar o resumo das faltas por meio de pagamento.'); }
  }, [summaryMonth]);
  React.useEffect(() => { void reloadSourceSummary(); }, [reloadSourceSummary]);
  const saveDiscrepancy = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingDiscrepancy(true);
    try {
      await apiFetch('/store-closings/cash-discrepancies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...newDiscrepancy, amount: Number(newDiscrepancy.amount) }) });
      setNewDiscrepancy(previous => ({ ...previous, amount: '', reason: '' }));
      await Promise.all([cash.reload(),reloadDiscrepancies(),reloadSourceSummary()]);
      showToast?.('Divergência registrada com justificativa.', 'success');
    } catch (error) { showToast?.(error instanceof Error ? error.message : 'Não foi possível registrar a divergência.', 'error'); }
    finally { setSavingDiscrepancy(false); }
  };
  const reverseDiscrepancy = async (item: CashDiscrepancy) => {
    const reason = window.prompt('Justificativa do estorno da divergência:');
    if (reason === null) return;
    if (reason.trim().length < 5) { showToast?.('Informe uma justificativa de pelo menos cinco caracteres.', 'error'); return; }
    try {
      await apiFetch(`/store-closings/cash-discrepancies/${encodeURIComponent(item.id)}/reverse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      await Promise.all([cash.reload(),reloadDiscrepancies(),reloadSourceSummary()]);
      showToast?.('Divergência estornada; o registro permanece no histórico.', 'success');
    } catch (error) { showToast?.(error instanceof Error ? error.message : 'Não foi possível estornar.', 'error'); }
  };
  const storesCash = cash.rows;
  const notify = React.useRef(showToast);
  React.useEffect(() => { notify.current = showToast; }, [showToast]);
  React.useEffect(() => { if (cash.error) notify.current?.(cash.error, 'error'); }, [cash.error]);

  // Filtro de Busca
  const filteredStores = storesCash.filter(store => {
    if (searchTerm.trim() === '') return true;
    const q = searchTerm.toLowerCase();
    return (
      store.lojaNome.toLowerCase().includes(q) ||
      store.lojaCodigo.includes(q) ||
      store.cidade.toLowerCase().includes(q)
    );
  });

  const sorting = useTableSort(filteredStores, (store, key) => ({ lojaNome: store.lojaNome, totalEntradasDinheiro: store.totalEntradasDinheiro, totalDespesas: store.totalDespesas, totalSangrias: store.totalSangrias, totalDivergencias: store.totalDivergencias, saldoAtualEmCaixa: store.saldoAtualEmCaixa } as Record<string, string | number>)[key]);

  // Totais Consolidados da Rede
  const totalReferenciaRede = storesCash.reduce((acc, s) => acc + s.saldoReferencia, 0);
  const totalEntradasRede = storesCash.reduce((acc, s) => acc + s.totalEntradasDinheiro, 0);
  const totalDespesasRede = storesCash.reduce((acc, s) => acc + s.totalDespesas, 0);
  const totalSangriasRede = storesCash.reduce((acc, s) => acc + s.totalSangrias, 0);
  const totalDivergenciasRede = storesCash.reduce((acc, s) => acc + s.totalDivergencias, 0);
  const totalMontanteEmCaixaRede = storesCash.reduce((acc, s) => acc + s.saldoAtualEmCaixa, 0);
  const displayMoney = (amount: number) => cash.asOfDate ? formatCurrency(amount) : cash.loading ? 'Carregando...' : 'Indisponível';
  const selectedSourceSummary = sourceSummary.find(item => item.storeId === newDiscrepancy.storeId);

  return (
    <div className="max-w-[1700px] mx-auto space-y-6 pb-14 animate-in fade-in duration-200">
      {cash.error && <p role="alert" className="rounded-2xl bg-rose-50 p-4 text-sm font-semibold text-rose-800">{cash.error} {cash.asOfDate && 'Os valores exibidos são da última consulta bem-sucedida.'}</p>}
      
      {/* 1. CABEÇALHO DA PÁGINA DE CAIXA */}
      <div className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-xl shadow-slate-900/5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-md shadow-emerald-600/25">
              <Banknote className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                  Controle de Caixa das Unidades
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                  Dinheiro Físico em Espécie
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {storesCash.length} Unidades Cadastradas
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                Saldo atualizado com fechamentos aprovados e diferenças de dinheiro registradas pelo financeiro.
              </p>
            </div>
          </div>

        </div>

        {/* Informações de Apoio & Alertas de Sangria */}
        <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-emerald-500" />
              Lista Dinâmica Integrada ao Cadastro
            </span>
            <span>•</span>
            <span>Saldo de referência mais movimentos aprovados posteriores: entradas em dinheiro menos despesas, saídas e divergências em dinheiro.</span>
          </div>


        </div>
      </div>

      {/* 2. CARDS DE KPI CONSOLIDADOS DO CAIXA DA REDE */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Card 1: Montante Acumulado Total em Caixa */}
        <div className="p-5 rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Montante em Caixa (Rede)
            </span>
            <Banknote className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl lg:text-2xl font-black text-slate-900 dark:text-white font-mono">
            {displayMoney(totalMontanteEmCaixaRede)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Dinheiro físico disponível nas {storesCash.length} lojas
          </p>
        </div>

        {/* Card 2: Entradas em dinheiro após os saldos de referência */}
        <div className="p-5 rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Entradas após referência
            </span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-xl lg:text-2xl font-black text-slate-900 dark:text-white font-mono">
            {displayMoney(totalEntradasRede)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Vendas em espécie aprovadas após o saldo de referência
          </p>
        </div>

        {/* Card 3: Total Despesas Pagas pelo Caixa */}
        <div className="p-5 rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Despesas Pagas (Caixa)
            </span>
            <TrendingDown className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-xl lg:text-2xl font-black text-rose-600 dark:text-rose-400 font-mono">
            - {displayMoney(totalDespesasRede)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Gastos aprovados após o saldo de referência
          </p>
        </div>

        {/* Card 4: Total de Sangrias Realizadas */}
        <div className="p-5 rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Depósitos / Vales / Pagamentos
            </span>
            <ShieldAlert className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl lg:text-2xl font-black text-amber-600 dark:text-amber-400 font-mono">
            - {displayMoney(totalSangriasRede)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Saídas aprovadas após o saldo de referência
          </p>
        </div>

      </div>

      {/* 3. BARRA DE BUSCA E FILTROS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por unidade, cidade ou gerente..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 rounded-2xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold">
            {filteredStores.length} de {storesCash.length} Unidades
          </span>
        </div>
      </div>

      {/* 4. TABELA GERAL DO CAIXA DAS UNIDADES */}
      <div className="rounded-3xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[1000px]">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <SortHeader sort={sorting} column="lojaNome" className="py-3.5 px-4">Unidade / Loja</SortHeader>
                <SortHeader sort={sorting} column="totalEntradasDinheiro" className="py-3.5 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400">Entradas (+)</SortHeader>
                <SortHeader sort={sorting} column="totalDespesas" className="py-3.5 px-3 text-right font-bold text-rose-500">Despesas (-)</SortHeader>
                <SortHeader sort={sorting} column="totalSangrias" className="py-3.5 px-3 text-right font-bold text-amber-500">Sangrias (-)</SortHeader>
                <SortHeader sort={sorting} column="totalDivergencias" className="py-3.5 px-3 text-right">Diferenças em dinheiro (-)</SortHeader>
                <SortHeader sort={sorting} column="saldoAtualEmCaixa" className="py-3.5 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400">Montante Acumulado (=)</SortHeader>
                <th className="py-3.5 px-4 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {sorting.rows.map(store => {
                return (
                  <tr
                    key={store.lojaId}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition group"
                  >
                    {/* Unidade */}
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                      <div>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm">
                            {store.lojaNome}
                          </div>
                          {store.cidade && <div className="text-[10px] text-slate-400 font-normal">
                            {store.cidade}
                          </div>}
                        </div>
                      </div>
                    </td>

                    {/* Entradas em Dinheiro */}
                    <td className="py-3.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      + {displayMoney(store.totalEntradasDinheiro)}
                    </td>

                    {/* Despesas Pagas */}
                    <td className="py-3.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                      - {displayMoney(store.totalDespesas)}
                    </td>

                    {/* Sangrias */}
                    <td className="py-3.5 px-3 text-right font-mono font-medium text-amber-600 dark:text-amber-400">
                      - {displayMoney(store.totalSangrias)}
                    </td>

                    {/* Montante Acumulado em Caixa */}
                    <td className="py-3.5 px-3 text-right font-mono text-rose-600 dark:text-rose-400">- {displayMoney(store.totalDivergencias)}</td>
                    <td className="py-3.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {displayMoney(store.saldoAtualEmCaixa)}
                    </td>

                    {/* Ações: Ver Gastos por Dia */}
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectingStoreId(store.lojaId)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 transition cursor-pointer flex items-center gap-1.5 mx-auto active:scale-95 shadow-2xs"
                        title="Ver lista de todos os gastos e despesas separados por dia"
                      >
                        <Receipt className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>Ver Gastos por Dia</span>
                      </button>
                      <button type="button" onClick={() => openShortage(store.lojaId)} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50" aria-label={`Registrar falta na unidade ${store.lojaNome}`}>
                        Registrar falta
                      </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Linha de Totais da Rede no Rodapé */}
            <tfoot>
              <tr className="bg-slate-100/90 dark:bg-slate-900 border-t-2 border-slate-200 dark:border-slate-800 font-black text-xs text-slate-900 dark:text-white">
                <td className="py-4 px-4 uppercase tracking-wider">
                  Total Consolidado da Rede ({storesCash.length} Lojas)
                </td>
                <td className="py-4 px-3 text-right font-mono text-slate-600 dark:text-slate-400">
                  + {displayMoney(totalEntradasRede)}
                </td>
                <td className="py-4 px-3 text-right font-mono text-rose-600 dark:text-rose-400">
                  - {displayMoney(totalDespesasRede)}
                </td>
                <td className="py-4 px-3 text-right font-mono text-amber-600 dark:text-amber-400">
                  - {displayMoney(totalSangriasRede)}
                </td>
                <td className="py-4 px-3 text-right font-mono text-rose-600 dark:text-rose-400">- {displayMoney(totalDivergenciasRede)}</td>
                <td className="py-4 px-3 text-right font-mono text-emerald-600 dark:text-emerald-400">
                  {displayMoney(totalMontanteEmCaixaRede)}
                </td>
                <td className="py-4 px-4 text-right text-slate-400 text-[11px] font-normal">
                  Base: {displayMoney(totalReferenciaRede)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {shortageStoreId && <div role="dialog" aria-modal="true" aria-labelledby="shortage-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-5">
        <section className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#0B132B] sm:p-6">
        <div className="mb-2 flex items-start justify-between gap-3">
          <div><h2 id="shortage-title" className="text-lg font-bold text-slate-900 dark:text-white">Registrar falta · {storesCash.find(store => store.lojaId === shortageStoreId)?.lojaNome}</h2>
            <p className="text-xs text-slate-500">Unidade selecionada na tabela</p></div>
          <button type="button" autoFocus disabled={savingDiscrepancy} onClick={() => setShortageStoreId(null)} aria-label="Fechar registro de falta" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
        </div>
        <p className="mb-4 text-xs text-slate-500">A falta desconta o meio escolhido no resumo do mês, com justificativa e histórico. Se for em dinheiro, também reduz o saldo físico da unidade. O fechamento aprovado permanece registrado para auditoria. Se ele for retificado pelo mesmo motivo, estorne a falta para evitar desconto duplicado.</p>
        <form onSubmit={saveDiscrepancy} className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold">Data da diferença<input type="date" required max={businessDate()} value={newDiscrepancy.eventDate} onChange={event => setNewDiscrepancy(old => ({ ...old,eventDate:event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
          <label className="text-xs font-semibold">Fonte<select value={newDiscrepancy.source} onChange={event => setNewDiscrepancy(old => ({ ...old,source:event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900">{Object.entries(SOURCE_LABELS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-xs font-semibold">Valor (R$)<input type="number" min="0.01" step="0.01" required value={newDiscrepancy.amount} onChange={event => setNewDiscrepancy(old => ({ ...old,amount:event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
          <label className="text-xs font-semibold sm:col-span-2">Justificativa<input type="text" minLength={5} maxLength={2000} required value={newDiscrepancy.reason} onChange={event => setNewDiscrepancy(old => ({ ...old,reason:event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900" /></label>
          <button type="submit" disabled={savingDiscrepancy || cash.loading} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2">{savingDiscrepancy ? 'Registrando...' : 'Registrar falta'}</button>
        </form>
        {newDiscrepancy.storeId && <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <p className="p-3 text-sm font-semibold text-slate-800 dark:text-slate-200">Recebimentos aprovados e faltas · {summaryMonth.split('-').reverse().join('/')}</p>
          <table className="w-full min-w-[550px] text-left text-xs"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="p-3">Meio</th><th className="p-3 text-right">Previsto</th><th className="p-3 text-right">Falta (-)</th><th className="p-3 text-right">Sobra (+)</th><th className="p-3 text-right">Apurado</th></tr></thead>
            <tbody>{Object.entries(SOURCE_LABELS).map(([source,label]) => <tr key={source} className="border-t border-slate-200 dark:border-slate-700"><th className="p-3 font-medium">{label}</th><td className="p-3 text-right">{formatCurrency((selectedSourceSummary?.registered[source] || 0) / 100)}</td><td className="p-3 text-right text-rose-600">- {formatCurrency((selectedSourceSummary?.shortages[source] || 0) / 100)}</td><td className="p-3 text-right">{formatCurrency((selectedSourceSummary?.surpluses?.[source] || 0) / 100)}</td><td className="p-3 text-right font-semibold">{formatCurrency((selectedSourceSummary?.net[source] || 0) / 100)}</td></tr>)}</tbody>
          </table>
        </div>}
        {discrepancyError && <p role="alert" className="mt-3 text-sm text-rose-600">{discrepancyError}</p>}
        <div className="mt-5 space-y-2" aria-label="Histórico de faltas da unidade">{discrepancies.filter(item => item.storeId === shortageStoreId).map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
          <div><strong>{item.storeName}</strong> · {item.eventDate.split('-').reverse().join('/')} · {SOURCE_LABELS[item.source] || item.source} · <strong>{formatCurrency(item.amountCents / 100)}</strong>{item.reversedAt ? ' · Estornada' : ''}<p className="mt-1 text-slate-500">{item.reason}{item.reversalReason ? ` · Estorno: ${item.reversalReason}` : ''}</p></div>
          {!item.reversedAt && <button type="button" onClick={() => void reverseDiscrepancy(item)} className="rounded-lg border border-slate-300 px-2 py-1 font-semibold dark:border-slate-700">Estornar</button>}
        </div>)}</div>
        </section>
      </div>}

      {/* 5. MODAL BOX DE GASTOS SEPARADOS POR DIA */}
      <StoreDailyExpensesModal
        isOpen={Boolean(inspectingStoreId)}
        onClose={() => setInspectingStoreId(null)}
        store={storesCash.find(store => store.lojaId === inspectingStoreId) || null}
      />

    </div>
  );
};
