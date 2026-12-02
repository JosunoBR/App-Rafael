import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../utils/api';

type StoreRow = { storeId: string; storeName: string; checklists: number; pendingChecklists: number; orders: number; receivedOrders: number; projects: number; completedProjects: number };
type Summary = { checklists: number; completedChecklists: number; answers: { yes: number; no: number; na: number }; orders: number; receivedOrders: number; orderValueCents: number; projects: number; completedProjects: number; announcements: number; stores: StoreRow[] };
const money = (cents: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);

export function FranchiseAnalyticsPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [from, setFrom] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async (date: string) => {
    setLoading(true); setError('');
    try {
      const response = await apiFetch(`/franchise-analytics/summary${date ? `?from=${encodeURIComponent(date)}` : ''}`);
      setSummary(await response.json() as Summary);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os indicadores.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(''); }, [reload]);
  const cards = summary ? [
    ['Checklists concluídos', `${summary.completedChecklists} / ${summary.checklists}`],
    ['Respostas Sim / Não / N.A.', `${summary.answers.yes} / ${summary.answers.no} / ${summary.answers.na}`],
    ['Pedidos recebidos', `${summary.receivedOrders} / ${summary.orders}`],
    ['Valor solicitado', money(summary.orderValueCents)],
    ['Projetos concluídos', `${summary.completedProjects} / ${summary.projects}`],
    ['Comunicados publicados', String(summary.announcements)],
  ] : [];

  return <section className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" aria-labelledby="analytics-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="analytics-title" className="text-2xl font-bold">Indicadores de Franquias · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Dados calculados a partir dos registros locais.</p></header>
    <form onSubmit={event => { event.preventDefault(); void reload(from); }} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <label className="text-sm dark:text-white">Criados a partir de<input type="date" className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800" value={from} onChange={event => setFrom(event.target.value)} /></label>
      <button disabled={loading} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Aplicar filtro</button>
      <button type="button" disabled={loading} onClick={() => { setFrom(''); void reload(''); }} className="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:text-white">Limpar</button>
    </form>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {loading ? <p role="status" className="text-sm text-slate-500">Carregando indicadores...</p> : summary && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cards.map(([name, value]) => <div key={name} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><p className="text-sm text-slate-500">{name}</p><p className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-300">{value}</p></div>)}</div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"><table className="w-full min-w-[680px] text-left text-sm"><caption className="p-4 text-left font-bold dark:text-white">Visão por unidade</caption>
        <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-200"><tr><th scope="col" className="p-3">Unidade</th><th scope="col" className="p-3">Vistorias</th><th scope="col" className="p-3">Pendentes</th><th scope="col" className="p-3">Pedidos</th><th scope="col" className="p-3">Recebidos</th><th scope="col" className="p-3">Projetos</th><th scope="col" className="p-3">Concluídos</th></tr></thead>
        <tbody>{summary.stores.map(row => <tr key={row.storeId} className="border-t border-slate-100 dark:border-slate-700 dark:text-white"><th scope="row" className="p-3">{row.storeName}</th><td className="p-3">{row.checklists}</td><td className="p-3">{row.pendingChecklists}</td><td className="p-3">{row.orders}</td><td className="p-3">{row.receivedOrders}</td><td className="p-3">{row.projects}</td><td className="p-3">{row.completedProjects}</td></tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
