import { useCallback, useEffect, useState } from 'react';
import type { User } from '../../../shared/types';
import { apiFetch } from '../../../utils/api';

type Statistics = { suppressed: boolean; sampleSize: number | null; counts?: Record<string, number>; nps?: number; detractors?: number; passives?: number; promoters?: number };
type Dashboard = { period: string; overall: Statistics; stores: Array<Statistics & { storeId: string; storeName: string }> };
const emotions = ['nervoso', 'triste', 'normal', 'feliz', 'encantado'] as const;

export function FranchiseSurveyPage({ survey, currentUser }: { survey: 'nes' | 'nps'; currentUser: User }) {
  const [period, setPeriod] = useState('');
  const [status, setStatus] = useState<{ period: string; submittedAt: string | null } | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const reload = useCallback(async (selectedPeriod: string) => {
    setLoading(true); setError('');
    try {
      const [summary, myStatus] = await Promise.all([
        apiFetch(`/franchise-surveys/${survey}/dashboard${selectedPeriod ? `?period=${encodeURIComponent(selectedPeriod)}` : ''}`).then(response => response.json() as Promise<Dashboard>),
        currentUser.storeId ? apiFetch(`/franchise-surveys/${survey}/status`).then(response => response.json() as Promise<{ period: string; submittedAt: string | null }>) : Promise.resolve(null),
      ]);
      setDashboard(summary); setStatus(myStatus);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a pesquisa.'); }
    finally { setLoading(false); }
  }, [survey, currentUser.storeId]);
  useEffect(() => { void reload(''); }, [reload]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(`/franchise-surveys/${survey}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer: survey === 'nes' ? answer : Number(answer) }) });
      setAnswer(''); setNotice('Resposta registrada para este mês.');
      await reload(period);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível registrar a resposta.'); }
    finally { setPending(false); }
  };
  const title = survey === 'nes' ? 'NES · Bem-estar na unidade' : 'NPS · Avaliação da unidade';
  const renderMetrics = (item: Statistics) => item.suppressed ? <p className="text-sm text-slate-500">Indicadores disponíveis a partir de cinco respostas neste grupo.</p> :
    <div className="text-sm dark:text-slate-200"><p>Amostra: {item.sampleSize}</p>{survey === 'nes' ?
      <p>{emotions.map(emotion => `${emotion}: ${item.counts?.[emotion] ?? 0}`).join(' · ')}</p> :
      <p>Nota NPS: {item.nps} · Promotores: {item.promoters} · Neutros: {item.passives} · Detratores: {item.detractors}</p>}</div>;

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="survey-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="survey-title" className="text-2xl font-bold">{title}</h1><p className="mt-2 text-sm text-slate-200">Uma resposta por pessoa e mês; o painel mostra somente grupos com amostra suficiente.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {currentUser.storeId && !status?.submittedAt && <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h2 className="font-bold dark:text-white">Sua resposta neste mês</h2>
      {survey === 'nes' ? <fieldset className="space-y-2"><legend className="text-sm dark:text-white">Como você está se sentindo na unidade?</legend>{emotions.map(emotion => <label key={emotion} className="flex gap-2 text-sm capitalize dark:text-white"><input type="radio" name="emotion" required checked={answer === emotion} onChange={() => setAnswer(emotion)} />{emotion}</label>)}</fieldset> :
        <label className="block text-sm dark:text-white">De 0 a 10, que nota você dá à experiência?<select required className="mt-2 block w-full rounded-lg border border-slate-300 bg-white p-2 dark:bg-slate-800" value={answer} onChange={event => setAnswer(event.target.value)}><option value="">Selecione</option>{Array.from({ length: 11 }, (_, score) => <option key={score} value={score}>{score}</option>)}</select></label>}
      <button disabled={pending || !answer} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Enviar resposta</button>
    </form>}
    {status?.submittedAt && <p className="rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">Sua resposta deste mês foi registrada em {new Date(status.submittedAt).toLocaleString('pt-BR')}.</p>}
    <form onSubmit={event => { event.preventDefault(); void reload(period); }} className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><label className="text-sm dark:text-white">Período do painel<input type="month" className="mt-1 block rounded-lg border border-slate-300 p-2 dark:bg-slate-800" value={period} onChange={event => setPeriod(event.target.value)} /></label><button disabled={loading} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm text-white disabled:opacity-50">Consultar</button></form>
    {loading ? <p role="status" className="text-sm text-slate-500">Carregando...</p> : dashboard && <><div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><h2 className="mb-2 font-bold dark:text-white">Rede · {dashboard.period}</h2>{renderMetrics(dashboard.overall)}</div>
      <div className="grid gap-3 sm:grid-cols-2">{dashboard.stores.map(store => <article key={store.storeId} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><h3 className="mb-2 font-bold dark:text-white">{store.storeName}</h3>{renderMetrics(store)}</article>)}</div></>}
  </section>;
}
