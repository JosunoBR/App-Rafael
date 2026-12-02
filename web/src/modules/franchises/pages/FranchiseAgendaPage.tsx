import { useCallback, useEffect, useState } from 'react';
import type { StoreConfig, User } from '../../../shared/types';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';

type Event = { id: string; title: string; storeName: string | null; startsAt: string; endsAt: string; participants: string; agenda: string; minutes: string; status: 'scheduled' | 'completed' | 'cancelled' };
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const format = (date: string) => new Date(date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function FranchiseAgendaPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' || (currentUser.role === 'diretoria' && currentUser.permissions?.['nav:franchise_agenda'] !== false);
  const [events, setEvents] = useState<Event[]>([]);
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [title, setTitle] = useState('');
  const [storeId, setStoreId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [participants, setParticipants] = useState('');
  const [agenda, setAgenda] = useState('');
  const [minutes, setMinutes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      const response = await apiFetch('/franchise-agenda');
      setEvents(await response.json() as Event[]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a agenda.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); if (manager) void fetchStoresFromDb().then(items => setStores(items.filter(item => item.active))).catch(() => setError('Não foi possível carregar as unidades.')); }, [reload, manager]);
  const post = async (url: string, data: unknown) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      await reload(); setNotice('Evento salvo.'); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o evento.'); return false; }
    finally { setPending(false); }
  };
  const schedule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (new Date(endsAt) <= new Date(startsAt)) { setError('O término deve ser posterior ao início.'); return; }
    if (await post('/franchise-agenda', { title, storeId: storeId || null, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), participants, agenda })) {
      setTitle(''); setStoreId(''); setStartsAt(''); setEndsAt(''); setParticipants(''); setAgenda('');
    }
  };

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="agenda-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="agenda-title" className="text-2xl font-bold">Agenda · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Visitas e reuniões com pauta, participantes e registro de conclusão.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={schedule} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2">
      <h2 className="font-bold dark:text-white sm:col-span-2">Agendar evento</h2>
      <label className="text-sm dark:text-white sm:col-span-2">Assunto<input required maxLength={160} className={input} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Início<input required type="datetime-local" className={input} value={startsAt} onChange={event => setStartsAt(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Término<input required type="datetime-local" className={input} value={endsAt} onChange={event => setEndsAt(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Unidade (opcional)<select className={input} value={storeId} onChange={event => setStoreId(event.target.value)}><option value="">Somente matriz</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label className="text-sm dark:text-white">Participantes<input maxLength={2000} className={input} value={participants} onChange={event => setParticipants(event.target.value)} placeholder="Nomes dos convidados" /></label>
      <label className="text-sm dark:text-white sm:col-span-2">Pauta<textarea maxLength={5000} className={input} value={agenda} onChange={event => setAgenda(event.target.value)} /></label>
      <button disabled={pending} className={button}>Agendar</button>
    </form>}
    <div className="space-y-3"><h2 className="text-lg font-bold dark:text-white">Eventos</h2>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : !events.length ? <p className="rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">Nenhum evento registrado.</p> : events.map(event => <article key={event.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold dark:text-white">{event.title}</h3><span className="text-sm text-emerald-700 dark:text-emerald-300">{{ scheduled: 'Agendado', completed: 'Concluído', cancelled: 'Cancelado' }[event.status]}</span></div>
        <p className="text-sm text-slate-600 dark:text-slate-300">{format(event.startsAt)} a {format(event.endsAt)} · {event.storeName || 'Matriz'}</p>
        {event.participants && <p className="whitespace-pre-wrap text-sm dark:text-white">Participantes: {event.participants}</p>}
        {event.agenda && <p className="whitespace-pre-wrap text-sm dark:text-white">Pauta: {event.agenda}</p>}
        {event.minutes && <p className="whitespace-pre-wrap text-sm dark:text-white">Registro: {event.minutes}</p>}
        {manager && event.status === 'scheduled' && <div className="space-y-2"><label className="block text-sm dark:text-white">Registro da reunião<textarea maxLength={10000} className={input} value={minutes[event.id] || ''} onChange={change => setMinutes(previous => ({ ...previous, [event.id]: change.target.value }))} /></label>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={pending || !minutes[event.id]?.trim()} className={button} onClick={() => void post(`/franchise-agenda/${event.id}/close`, { status: 'completed', minutes: minutes[event.id] })}>Concluir</button>
            <button type="button" disabled={pending} className="rounded-lg border border-rose-200 px-4 py-2 text-sm text-rose-800" onClick={() => void post(`/franchise-agenda/${event.id}/close`, { status: 'cancelled' })}>Cancelar</button></div></div>}
      </article>)}
    </div>
  </section>;
}
