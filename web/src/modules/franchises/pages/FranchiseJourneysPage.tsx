import { useCallback, useEffect, useState } from 'react';
import type { StoreConfig, User } from '../../../shared/types';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';

type Activity = { id: string; title: string; dueDate: string | null; status: 'open' | 'done'; note: string };
type Journey = { id: string; title: string; storeName: string; status: 'active' | 'completed'; tags: string[]; activities: Activity[]; trail: Array<{ activityId: string | null; action: string; occurredAt: string }> };
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

export function FranchiseJourneysPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' || (currentUser.role === 'diretoria' && currentUser.permissions?.['nav:franchise_journey'] !== false);
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [title, setTitle] = useState(''); const [storeId, setStoreId] = useState(''); const [tags, setTags] = useState('');
  const [activities, setActivities] = useState<Array<{ title: string; dueDate: string }>>([{ title: '', dueDate: '' }]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true); const [pending, setPending] = useState(false);
  const reload = useCallback(async () => {
    try { const response = await apiFetch('/franchise-journeys'); setJourneys(await response.json() as Journey[]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as jornadas.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); if (manager) void fetchStoresFromDb().then(items => setStores(items.filter(item => item.active))).catch(() => setError('Não foi possível carregar as unidades.')); }, [reload, manager]);
  const post = async (route: string, payload: unknown) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(`/franchise-journeys${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      await reload(); setNotice('Jornada atualizada.'); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.'); return false; }
    finally { setPending(false); }
  };
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await post('', { title, storeId, tags: tags.split(',').map(item => item.trim()).filter(Boolean), activities: activities.map(item => ({ title: item.title, dueDate: item.dueDate || null })) })) {
      setTitle(''); setStoreId(''); setTags(''); setActivities([{ title: '', dueDate: '' }]);
    }
  };

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="journey-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="journey-title" className="text-2xl font-bold">Jornadas · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Trilhas de atividades por unidade e acompanhamento da execução.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={create} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><h2 className="font-bold dark:text-white">Nova jornada</h2>
      <label className="block text-sm dark:text-white">Título<input required maxLength={160} className={input} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label className="block text-sm dark:text-white">Unidade<select required className={input} value={storeId} onChange={event => setStoreId(event.target.value)}><option value="">Selecione</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label className="block text-sm dark:text-white">Etiquetas (separadas por vírgula)<input maxLength={500} className={input} value={tags} onChange={event => setTags(event.target.value)} /></label>
      <fieldset className="space-y-2"><legend className="font-semibold dark:text-white">Atividades</legend>{activities.map((activity, index) => <div key={index} className="flex flex-wrap gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <input required maxLength={200} aria-label={`Atividade ${index + 1}`} className={`${input} min-w-[160px] flex-1`} value={activity.title} onChange={event => setActivities(previous => previous.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} />
        <input type="date" aria-label={`Prazo da atividade ${index + 1}`} className={input} value={activity.dueDate} onChange={event => setActivities(previous => previous.map((item, i) => i === index ? { ...item, dueDate: event.target.value } : item))} />
        <button type="button" disabled={activities.length === 1} className="text-sm text-rose-700 disabled:opacity-50" onClick={() => setActivities(previous => previous.filter((_, i) => i !== index))}>Remover</button>
      </div>)}<button type="button" disabled={activities.length >= 100} className="text-sm font-semibold text-emerald-700" onClick={() => setActivities(previous => [...previous, { title: '', dueDate: '' }])}>+ Atividade</button></fieldset>
      <button disabled={pending || !stores.length} className={button}>Criar jornada</button>
    </form>}
    <div className="space-y-3"><h2 className="text-lg font-bold dark:text-white">Trilhas</h2>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : !journeys.length ? <p className="rounded-xl border border-slate-200 p-8 text-sm text-slate-500">Nenhuma jornada cadastrada.</p> : journeys.map(journey => <article key={journey.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold dark:text-white">{journey.title} · {journey.storeName}</h3><span className="text-sm text-emerald-700">{journey.status === 'active' ? 'Em andamento' : 'Concluída'}</span></div>
        {Boolean(journey.tags.length) && <p className="text-xs text-slate-500">Etiquetas: {journey.tags.join(', ')}</p>}
        <ol className="space-y-2">{journey.activities.map(activity => <li key={activity.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><p className="text-sm font-semibold dark:text-white">{activity.title} · {activity.status === 'done' ? 'Concluída' : 'Aberta'}{activity.dueDate ? ` · ${activity.dueDate}` : ''}</p>
          {activity.note && <p className="mt-1 whitespace-pre-wrap text-sm dark:text-slate-200">{activity.note}</p>}
          {journey.status === 'active' && activity.status === 'open' && <div className="mt-2 space-y-2"><label className="block text-sm dark:text-white">Registro opcional<textarea maxLength={5000} className={input} value={notes[activity.id] || ''} onChange={event => setNotes(previous => ({ ...previous, [activity.id]: event.target.value }))} /></label><button type="button" disabled={pending} className={button} onClick={() => void post(`/${journey.id}/activities/${activity.id}/done`, { note: notes[activity.id] || '' })}>Concluir atividade</button></div>}
        </li>)}</ol>
        {manager && journey.status === 'active' && journey.activities.every(activity => activity.status === 'done') && <button type="button" disabled={pending} className={button} onClick={() => void post(`/${journey.id}/complete`, {})}>Encerrar jornada</button>}
        <details className="text-xs text-slate-500"><summary>Trilha de ações</summary><ul>{journey.trail.map((event, index) => <li key={index}>{new Date(event.occurredAt).toLocaleString('pt-BR')} · {event.action}</li>)}</ul></details>
      </article>)}
    </div>
  </section>;
}
