import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Megaphone } from 'lucide-react';
import { apiFetch } from '../../../utils/api';

type InboxItem = {
  id: string;
  title: string;
  body: string;
  authorName: string;
  createdAt: string;
  readAt: string | null;
};

export function AnnouncementInboxPage() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      setError('');
      const response = await apiFetch('/franchise-announcements/inbox');
      setItems(await response.json() as InboxItem[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os comunicados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const confirmRead = async (id: string) => {
    setPending(id);
    setError('');
    try {
      const response = await apiFetch(`/franchise-announcements/${encodeURIComponent(id)}/read`, { method: 'POST' });
      const receipt = await response.json() as { readAt: string };
      setItems(previous => previous.map(item => item.id === id ? { ...item, readAt: receipt.readAt } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível confirmar a leitura.');
    } finally {
      setPending(null);
    }
  };

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="inbox-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white">
      <h1 id="inbox-title" className="flex items-center gap-3 text-2xl font-bold"><Megaphone aria-hidden="true" /> Comunicados da Mega 12</h1>
      <p className="mt-2 text-sm text-slate-200">Avisos enviados à sua unidade pela matriz.</p>
    </header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
    {loading ? <p role="status" className="text-sm text-slate-500">Carregando comunicados...</p> :
      items.length ? items.map(item => <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-bold text-slate-900 dark:text-white">{item.title}</h2>
            <p className="mt-1 text-xs text-slate-500">{new Date(item.createdAt).toLocaleString('pt-BR')} · {item.authorName}</p></div>
          {item.readAt ? <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Lido em {new Date(item.readAt).toLocaleString('pt-BR')}</span> : <span className="rounded-lg bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Não lido</span>}
        </div>
        <p className="mt-4 whitespace-pre-wrap border-t border-slate-100 pt-4 text-sm leading-relaxed text-slate-700 dark:border-slate-700 dark:text-slate-200">{item.body}</p>
        {!item.readAt && <button type="button" disabled={pending !== null} onClick={() => void confirmRead(item.id)} className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{pending === item.id ? 'Confirmando...' : 'Confirmar leitura'}</button>}
      </article>) : <p className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">Nenhum comunicado para sua unidade.</p>}
  </section>;
}
