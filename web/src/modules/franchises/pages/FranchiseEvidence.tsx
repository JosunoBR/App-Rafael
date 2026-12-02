import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../utils/api';

type Evidence = { id: string; name: string; sizeBytes: number; uploadedAt: string };
type Props = { type: 'checklist' | 'project_task'; parentId: string; readOnly: boolean };

export function FranchiseEvidence({ type, parentId, readOnly }: Props) {
  const [files, setFiles] = useState<Evidence[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const response = await apiFetch(`/franchise-evidence/list/${type}/${encodeURIComponent(parentId)}`);
      setFiles(await response.json() as Evidence[]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as imagens.'); }
  }, [type, parentId]);
  useEffect(() => { void load(); }, [load]);

  const upload = async () => {
    if (!file) return;
    setBusy(true); setError('');
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('A imagem deve ter até 5 MB.');
      await apiFetch(`/franchise-evidence/${type}/${encodeURIComponent(parentId)}?request=${crypto.randomUUID()}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name), 'Idempotency-Key': crypto.randomUUID() },
        body: file,
      });
      setFile(null);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível anexar a imagem.'); }
    finally { setBusy(false); }
  };

  const download = async (item: Evidence) => {
    setBusy(true); setError('');
    try {
      const response = await apiFetch(`/franchise-evidence/${encodeURIComponent(item.id)}/download`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = item.name; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível baixar a imagem.'); }
    finally { setBusy(false); }
  };

  return <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
    <h4 className="text-sm font-semibold dark:text-white">Imagens da vistoria ou tarefa</h4>
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    {files.length ? <ul className="space-y-1">{files.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 text-xs dark:text-slate-200"><button type="button" disabled={busy} className="font-semibold text-emerald-700 underline disabled:opacity-50" onClick={() => void download(item)}>{item.name}</button><span>{(item.sizeBytes / 1024).toFixed(0)} KB · {new Date(item.uploadedAt).toLocaleString('pt-BR')}</span></li>)}</ul> : <p className="text-xs text-slate-500">Nenhuma imagem anexada.</p>}
    {!readOnly && <div className="flex flex-wrap items-center gap-2"><input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Selecionar imagem" onChange={event => setFile(event.target.files?.[0] || null)} className="max-w-full text-xs dark:text-white" />
      <button type="button" disabled={busy || !file} className="rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50 dark:text-emerald-300" onClick={() => void upload()}>{busy ? 'Enviando...' : 'Anexar imagem'}</button></div>}
  </div>;
}
