import { useCallback, useEffect, useState } from 'react';
import type { User } from '../../../shared/types';
import type { ActiveNavTab } from '../../../shared/permissions';
import { apiFetch } from '../../../utils/api';

type Unit = { id: string; name: string; shortName: string | null; cluster: string; defaultWeight: number; active: number; activeUsers: number };
type Draft = { id: string; name: string; shortName: string; cluster: string; defaultWeight: string; active: boolean };
const empty = (): Draft => ({ id: '', name: '', shortName: '', cluster: 'A', defaultWeight: '1', active: true });
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

export function FranchiseUnitsPage({ currentUser, onSelectNav }: { currentUser: User; onSelectNav: (tab: ActiveNavTab) => void }) {
  const manager = currentUser.id === 'usr_root' || currentUser.role === 'diretoria';
  const [units, setUnits] = useState<Unit[]>([]);
  const [draft, setDraft] = useState<Draft>(empty);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    try { const response = await apiFetch('/franchise-units'); setUnits(await response.json() as Unit[]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível consultar as unidades.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const edit = (unit: Unit) => { setDraft({ id: unit.id, name: unit.name, shortName: unit.shortName || '', cluster: unit.cluster, defaultWeight: String(unit.defaultWeight), active: Boolean(unit.active) }); setEditing(true); setError(''); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await apiFetch(editing ? `/franchise-units/${encodeURIComponent(draft.id)}` : '/franchise-units', {
        method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, defaultWeight: Number(draft.defaultWeight) }),
      });
      setDraft(empty()); setEditing(false); await reload(); setNotice('Unidade salva.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a unidade.'); }
    finally { setBusy(false); }
  };
  const visible = units.filter(unit => `${unit.name} ${unit.shortName || ''} ${unit.id}`.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')));
  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="units-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="units-title" className="text-2xl font-bold">Unidades · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Cadastro de lojas e vínculo com os usuários.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={save} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2"><h2 className="font-bold dark:text-white sm:col-span-2">{editing ? `Editar ${draft.id}` : 'Nova unidade'}</h2>
      {!editing && <label className="text-sm dark:text-white">Código<input required maxLength={100} pattern="[a-zA-Z0-9_-]+" className={input} value={draft.id} onChange={event => setDraft(previous => ({ ...previous, id: event.target.value }))} /></label>}
      <label className="text-sm dark:text-white">Nome<input required maxLength={160} className={input} value={draft.name} onChange={event => setDraft(previous => ({ ...previous, name: event.target.value }))} /></label>
      <label className="text-sm dark:text-white">Nome curto<input maxLength={80} className={input} value={draft.shortName} onChange={event => setDraft(previous => ({ ...previous, shortName: event.target.value }))} /></label>
      <label className="text-sm dark:text-white">Grupo<input required maxLength={20} className={input} value={draft.cluster} onChange={event => setDraft(previous => ({ ...previous, cluster: event.target.value }))} /></label>
      <label className="text-sm dark:text-white">Peso padrão<input required type="number" min="0" max="100000" step="0.01" className={input} value={draft.defaultWeight} onChange={event => setDraft(previous => ({ ...previous, defaultWeight: event.target.value }))} /></label>
      {editing && <label className="flex items-center gap-2 text-sm dark:text-white"><input type="checkbox" checked={draft.active} onChange={event => setDraft(previous => ({ ...previous, active: event.target.checked }))} />Unidade ativa</label>}
      <div className="flex gap-2 sm:col-span-2"><button disabled={busy} className={button}>{editing ? 'Salvar alterações' : 'Criar unidade'}</button>{editing && <button type="button" className="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:text-white" onClick={() => { setEditing(false); setDraft(empty()); }}>Cancelar</button>}</div>
    </form>}
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold dark:text-white">Unidades cadastradas · {units.length}</h2>{manager && <button type="button" onClick={() => onSelectNav('users')} className="text-sm font-semibold text-emerald-700 underline">Gerenciar usuários vinculados</button>}</div>
      <label className="block text-sm dark:text-white">Buscar unidade<input className={input} value={search} onChange={event => setSearch(event.target.value)} /></label>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : !visible.length ? <p className="text-sm text-slate-500">Nenhuma unidade encontrada.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[550px] text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-3">Unidade</th><th className="p-3">Código</th><th className="p-3">Grupo</th><th className="p-3">Usuários ativos</th><th className="p-3">Situação</th>{manager && <th className="p-3">Ação</th>}</tr></thead><tbody>{visible.map(unit => <tr key={unit.id} className="border-t border-slate-200 dark:border-slate-700 dark:text-white"><th scope="row" className="p-3">{unit.name}</th><td className="p-3">{unit.id}</td><td className="p-3">{unit.cluster}</td><td className="p-3">{unit.activeUsers}</td><td className="p-3">{unit.active ? 'Ativa' : 'Inativa'}</td>{manager && <td className="p-3"><button type="button" onClick={() => edit(unit)} className="text-emerald-700 underline">Editar</button></td>}</tr>)}</tbody></table></div>}
    </div>
  </section>;
}
