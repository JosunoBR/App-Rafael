import { useCallback, useEffect, useState } from 'react';
import type { StoreConfig, User } from '../../../shared/types';
import type { ActiveNavTab } from '../../../shared/permissions';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';

type Person = { id: string; nome: string; cargo: string | null; role: string; storeId: string | null; storeName: string | null };
type Document = { id: string; name: string; sizeBytes: number; personId: string | null; uploadedAt: string };
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

export function FranchiseDirectoryPage({ currentUser, onSelectNav }: { currentUser: User; onSelectNav: (tab: ActiveNavTab) => void }) {
  const manager = currentUser.id === 'usr_root' || currentUser.role === 'diretoria';
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [selectedStore, setSelectedStore] = useState(currentUser.storeId || '');
  const [documents, setDocuments] = useState<Document[]>([]);
  const [personId, setPersonId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!manager) return;
    void Promise.all([fetchStoresFromDb(), apiFetch('/franchise-directory/people').then(response => response.json() as Promise<Person[]>)])
      .then(([registered, users]) => { setStores(registered); setPeople(users); setSelectedStore(previous => previous || registered[0]?.id || ''); })
      .catch(cause => setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o diretório.'));
  }, [manager]);
  const reload = useCallback(async (storeId: string) => {
    if (!storeId) return;
    setError('');
    try { const response = await apiFetch(`/franchise-directory/stores/${encodeURIComponent(storeId)}`);
      const result = await response.json() as { documents: Document[] }; setDocuments(result.documents);
    } catch (cause) { setDocuments([]); setError(cause instanceof Error ? cause.message : 'Não foi possível carregar documentos.'); }
  }, []);
  useEffect(() => { void reload(selectedStore); }, [reload, selectedStore]);
  const upload = async () => {
    if (!file || !selectedStore) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('O documento deve ter até 20 MB.');
      await apiFetch(`/franchise-directory/stores/${encodeURIComponent(selectedStore)}/files?request=${crypto.randomUUID()}`, {
        method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name), ...(personId ? { 'X-Person-Id': personId } : {}) }, body: file,
      });
      setFile(null); setNotice('Documento arquivado com acesso restrito.'); await reload(selectedStore);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível enviar o documento.'); }
    finally { setBusy(false); }
  };
  const download = async (item: Document) => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch(`/franchise-directory/files/${encodeURIComponent(item.id)}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = item.name; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível baixar o documento.'); }
    finally { setBusy(false); }
  };
  const storePeople = people.filter(person => person.storeId === selectedStore);

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="directory-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="directory-title" className="text-2xl font-bold">Pessoas e Documentos · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Pessoas vinculadas às unidades e arquivos protegidos.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><label className="block text-sm dark:text-white">Unidade<select className={input} value={selectedStore} onChange={event => { setSelectedStore(event.target.value); setPersonId(''); }}><option value="">Selecione</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <h2 className="mt-4 font-bold dark:text-white">Pessoas vinculadas</h2><ul className="mt-2 space-y-1 text-sm dark:text-slate-200">{storePeople.map(person => <li key={person.id}>{person.nome} · {person.cargo || person.role}</li>)}</ul>
      {!storePeople.length && <p className="mt-2 text-sm text-slate-500">Nenhum usuário vinculado a esta unidade.</p>}
      <button type="button" className="mt-3 text-sm font-semibold text-emerald-700 underline" onClick={() => onSelectNav('users')}>Abrir cadastro de usuários</button></div>}
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"><h2 className="font-bold dark:text-white">Documentos {manager ? 'da unidade selecionada' : 'disponíveis à unidade'}</h2>
      {manager && <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm dark:text-white">Vincular à pessoa (opcional; restringe à diretoria)<select className={input} value={personId} onChange={event => setPersonId(event.target.value)}><option value="">Documento da unidade</option>{storePeople.map(person => <option key={person.id} value={person.id}>{person.nome}</option>)}</select></label>
        <label className="text-sm dark:text-white">PDF ou imagem<input type="file" accept=".pdf,image/jpeg,image/png,image/webp" className="mt-2 block max-w-full text-xs" onChange={event => setFile(event.target.files?.[0] || null)} /></label>
        <button type="button" disabled={busy || !file || !selectedStore} className={button} onClick={() => void upload()}>Arquivar documento</button></div>}
      {documents.length ? <ul className="space-y-2">{documents.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700 dark:text-slate-200"><div>{item.name}<span className="block text-xs text-slate-500">{(item.sizeBytes / 1024).toFixed(0)} KB · {new Date(item.uploadedAt).toLocaleString('pt-BR')}{item.personId && manager ? ` · ${people.find(person => person.id === item.personId)?.nome || 'Pessoa vinculada'}` : ''}</span></div><button type="button" disabled={busy} className="text-sm font-semibold text-emerald-700 underline disabled:opacity-50" onClick={() => void download(item)}>Baixar</button></li>)}</ul> : <p className="text-sm text-slate-500">Nenhum documento visível para esta unidade.</p>}
    </div>
  </section>;
}
