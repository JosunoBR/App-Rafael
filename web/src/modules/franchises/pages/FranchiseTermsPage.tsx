import { useCallback, useEffect, useState } from 'react';
import type { StoreConfig, User } from '../../../shared/types';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';

type Term = { id: string; code: string; version: number; title: string; body: string; purpose: string; kind: 'acknowledgment' | 'consent'; status: 'active' | 'superseded'; storeIds: string[]; acceptedAt: string | null; revokedAt: string | null };
type Audit = { action: string; actorId: string; occurredAt: string };
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

export function FranchiseTermsPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' || (currentUser.role === 'diretoria' && currentUser.permissions?.['nav:franchise_lgpd'] !== false);
  const [terms, setTerms] = useState<Term[]>([]);
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [code, setCode] = useState(''); const [title, setTitle] = useState(''); const [body, setBody] = useState('');
  const [purpose, setPurpose] = useState(''); const [kind, setKind] = useState<Term['kind']>('acknowledgment'); const [storeIds, setStoreIds] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({}); const [auditByTerm, setAuditByTerm] = useState<Record<string, Audit[]>>({});
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [loading, setLoading] = useState(true); const [pending, setPending] = useState(false);
  const reload = useCallback(async () => {
    try { const response = await apiFetch('/franchise-terms'); setTerms(await response.json() as Term[]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os termos.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); if (manager) void fetchStoresFromDb().then(items => setStores(items.filter(item => item.active))).catch(() => setError('Não foi possível carregar as unidades.')); }, [reload, manager]);
  const post = async (route: string, data: unknown) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(`/franchise-terms${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      await reload(); setNotice('Registro salvo.'); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o registro.'); return false; }
    finally { setPending(false); }
  };
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await post('', { code, title, body, purpose: kind === 'consent' ? purpose : '', kind, storeIds })) {
      setCode(''); setTitle(''); setBody(''); setPurpose(''); setKind('acknowledgment'); setStoreIds([]);
    }
  };
  const showAudit = async (id: string) => {
    setError('');
    try { const response = await apiFetch(`/franchise-terms/${id}/audit`);
      const audit = await response.json() as Audit[];
      setAuditByTerm(previous => ({ ...previous, [id]: audit }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a trilha.'); }
  };

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="terms-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="terms-title" className="text-2xl font-bold">Termos e Privacidade · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Versões, ciência e consentimento com histórico de registros.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={create} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><h2 className="font-bold dark:text-white">Publicar versão do termo</h2>
      <p className="text-xs text-slate-500">Reutilize o mesmo código para criar uma nova versão; versões anteriores e seus registros são preservados.</p>
      <label className="block text-sm dark:text-white">Código estável<input required minLength={2} maxLength={60} pattern="[a-zA-Z0-9_-]+" className={input} value={code} onChange={event => setCode(event.target.value)} /></label>
      <label className="block text-sm dark:text-white">Título<input required maxLength={160} className={input} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label className="block text-sm dark:text-white">Modalidade<select className={input} value={kind} onChange={event => setKind(event.target.value as Term['kind'])}><option value="acknowledgment">Ciência da informação</option><option value="consent">Consentimento específico e revogável</option></select></label>
      {kind === 'consent' && <label className="block text-sm dark:text-white">Finalidade específica<input required maxLength={1000} className={input} value={purpose} onChange={event => setPurpose(event.target.value)} /></label>}
      <label className="block text-sm dark:text-white">Texto integral<textarea required maxLength={20000} rows={7} className={input} value={body} onChange={event => setBody(event.target.value)} /></label>
      <fieldset className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><legend className="text-sm font-semibold dark:text-white">Unidades (nenhuma = toda a rede)</legend><div className="grid gap-2 sm:grid-cols-2">{stores.map(store => <label key={store.id} className="flex gap-2 text-sm dark:text-white"><input type="checkbox" checked={storeIds.includes(store.id)} onChange={() => setStoreIds(previous => previous.includes(store.id) ? previous.filter(id => id !== store.id) : [...previous, store.id])} />{store.name}</label>)}</div></fieldset>
      <button disabled={pending} className={button}>Publicar termo</button>
    </form>}
    <div className="space-y-3"><h2 className="text-lg font-bold dark:text-white">Documentos</h2>{loading ? <p className="text-sm text-slate-500">Carregando...</p> : !terms.length ? <p className="rounded-xl border border-slate-200 p-8 text-sm text-slate-500">Nenhum termo publicado.</p> : terms.map(term => <article key={term.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold dark:text-white">{term.title} · versão {term.version}</h3><span className="text-xs text-emerald-700">{term.status === 'active' ? 'Atual' : 'Versão anterior'} · {term.kind === 'consent' ? 'Consentimento' : 'Ciência'}</span></div>
      {term.purpose && <p className="text-sm font-semibold dark:text-white">Finalidade: {term.purpose}</p>}
      <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-relaxed dark:bg-slate-800 dark:text-slate-200">{term.body}</p>
      {!manager && term.status === 'active' && (!term.acceptedAt || term.revokedAt) && <div className="space-y-2"><label className="flex items-start gap-2 text-sm dark:text-white"><input type="checkbox" checked={Boolean(confirmed[term.id])} onChange={event => setConfirmed(previous => ({ ...previous, [term.id]: event.target.checked }))} />{term.kind === 'consent' ? 'Li a finalidade e concordo com este tratamento específico.' : 'Li o texto desta versão e registro minha ciência.'}</label>
        <button type="button" disabled={pending || !confirmed[term.id]} className={button} onClick={() => void post(`/${term.id}/accept`, { confirmed: true })}>{term.kind === 'consent' ? 'Consentir' : 'Registrar ciência'}</button></div>}
      {!manager && term.kind === 'consent' && term.acceptedAt && !term.revokedAt && <button type="button" disabled={pending} className="rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-800 disabled:opacity-50" onClick={() => void post(`/${term.id}/revoke`, {})}>Revogar consentimento</button>}
      {!manager && term.acceptedAt && !term.revokedAt && <p className="text-xs text-emerald-700">Registro em {new Date(term.acceptedAt).toLocaleString('pt-BR')}</p>}
      {manager && <><button type="button" className="text-sm font-semibold text-emerald-700 underline" onClick={() => void showAudit(term.id)}>Consultar trilha de eventos</button>{auditByTerm[term.id] && <ul className="text-xs text-slate-600 dark:text-slate-300">{auditByTerm[term.id].map((item, index) => <li key={index}>{new Date(item.occurredAt).toLocaleString('pt-BR')} · {item.action} · usuário {item.actorId}</li>)}</ul>}</>}
    </article>)}</div>
  </section>;
}
