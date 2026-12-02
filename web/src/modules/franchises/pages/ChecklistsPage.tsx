import { useCallback, useEffect, useState } from 'react';
import type { User, StoreConfig } from '../../../shared/types';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';
import { FranchiseEvidence } from './FranchiseEvidence';

type Template = { id: string; title: string; category: string; description: string; questions: string[] };
type Answer = { result: '' | 'yes' | 'no' | 'na'; comment: string };
type Run = { id: string; title: string; category: string; storeName: string; scheduledAt: string; status: 'scheduled' | 'in_progress' | 'validation' | 'completed'; questions: string[]; answers: Answer[] | null };
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const statusLabel: Record<Run['status'], string> = { scheduled: 'Agendado', in_progress: 'Em andamento', validation: 'Em validação', completed: 'Concluído' };

export function ChecklistsPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' || (currentUser.role === 'diretoria' && currentUser.permissions?.['franchise:checklists:manage'] !== false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<string[]>(['']);
  const [templateId, setTemplateId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [answersByRun, setAnswersByRun] = useState<Record<string, Answer[]>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const [models, applications] = await Promise.all([
        apiFetch('/franchise-checklists/templates').then(response => response.json() as Promise<Template[]>),
        apiFetch('/franchise-checklists/runs').then(response => response.json() as Promise<Run[]>),
      ]);
      setTemplates(models);
      setRuns(applications);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os checklists.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void reload(); if (manager) void fetchStoresFromDb().then(items => setStores(items.filter(item => item.active))).catch(() => setError('Não foi possível carregar as unidades.')); }, [reload, manager]);

  const request = async (url: string, payload: unknown = {}) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      setNotice('Alteração salva no banco de dados.');
      await reload();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
      return false;
    } finally { setPending(false); }
  };

  const createTemplate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await request('/franchise-checklists/templates', { title, category, description, questions })) {
      setTitle(''); setCategory(''); setDescription(''); setQuestions(['']);
    }
  };
  const createRun = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await request('/franchise-checklists/runs', { templateId, storeId, scheduledAt })) {
      setStoreId(''); setScheduledAt('');
    }
  };
  const updateAnswer = (run: Run, index: number, update: Partial<Answer>) => {
    setAnswersByRun(previous => {
      const answers = previous[run.id] || run.questions.map(() => ({ result: '' as const, comment: '' }));
      return { ...previous, [run.id]: answers.map((answer, i) => i === index ? { ...answer, ...update } : answer) };
    });
  };

  return <section className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" aria-labelledby="checklists-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white">
      <h1 id="checklists-title" className="text-2xl font-bold">Checklists · Mega 12</h1>
      <p className="mt-2 text-sm text-slate-200">Modelos de vistoria, aplicações por unidade e validação.</p>
    </header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <div className="grid gap-4 lg:grid-cols-2">
      <form onSubmit={createTemplate} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <h2 className="font-bold dark:text-white">Novo modelo</h2>
        <label className="block text-sm dark:text-white">Nome do questionário<input required maxLength={160} className={field} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label className="block text-sm dark:text-white">Categoria<input required maxLength={100} className={field} value={category} onChange={event => setCategory(event.target.value)} /></label>
        <label className="block text-sm dark:text-white">Descrição<textarea maxLength={2000} className={field} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <fieldset className="space-y-2"><legend className="text-sm font-semibold dark:text-white">Perguntas</legend>
          {questions.map((question, index) => <div className="flex gap-2" key={index}>
            <input required maxLength={300} aria-label={`Pergunta ${index + 1}`} className={field} value={question} onChange={event => setQuestions(previous => previous.map((item, i) => i === index ? event.target.value : item))} />
            <button type="button" disabled={questions.length === 1} onClick={() => setQuestions(previous => previous.filter((_, i) => i !== index))} aria-label={`Remover pergunta ${index + 1}`} className="text-sm text-rose-700 disabled:opacity-40">Remover</button></div>)}
          <button type="button" disabled={questions.length >= 100} onClick={() => setQuestions(previous => [...previous, ''])} className="text-sm font-semibold text-emerald-700">+ Pergunta</button>
        </fieldset>
        <button disabled={pending} className={button}>Salvar modelo</button>
      </form>
      <form onSubmit={createRun} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <h2 className="font-bold dark:text-white">Agendar vistoria</h2>
        <label className="block text-sm dark:text-white">Modelo<select required className={field} value={templateId} onChange={event => setTemplateId(event.target.value)}><option value="">Selecione</option>{templates.map(template => <option key={template.id} value={template.id}>{template.title}</option>)}</select></label>
        <label className="block text-sm dark:text-white">Unidade<select required className={field} value={storeId} onChange={event => setStoreId(event.target.value)}><option value="">Selecione</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label className="block text-sm dark:text-white">Data da visita<input required type="date" className={field} value={scheduledAt} onChange={event => setScheduledAt(event.target.value)} /></label>
        <button disabled={pending || !templates.length || !stores.length} className={button}>Agendar</button>
      </form>
    </div>}
    <div className="space-y-3"><h2 className="text-lg font-bold dark:text-white">Vistorias</h2>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : runs.length ? runs.map(run => <article key={run.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold dark:text-white">{run.title} · {run.storeName}</h3><span className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{statusLabel[run.status]}</span></div>
        <p className="text-xs text-slate-500">{run.category} · {run.scheduledAt}</p>
        {run.status === 'scheduled' && <button type="button" disabled={pending} className={button} onClick={() => void request(`/franchise-checklists/runs/${run.id}/start`)}>Iniciar vistoria</button>}
        {run.status === 'in_progress' && <div className="space-y-3">{run.questions.map((question, index) => <fieldset key={index} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><legend className="text-sm font-semibold dark:text-white">{question}</legend>
          <select aria-label={`Resposta ${index + 1}`} className={field} value={answersByRun[run.id]?.[index]?.result || ''} onChange={event => updateAnswer(run, index, { result: event.target.value as Answer['result'] })}><option value="">Selecione uma resposta</option><option value="yes">Sim</option><option value="no">Não</option><option value="na">Não se aplica</option></select>
          <textarea aria-label={`Observação ${index + 1}`} maxLength={2000} placeholder="Observação (opcional)" className={`mt-2 ${field}`} value={answersByRun[run.id]?.[index]?.comment || ''} onChange={event => updateAnswer(run, index, { comment: event.target.value })} /></fieldset>)}
          <button type="button" disabled={pending} className={button} onClick={() => {
            const answers = answersByRun[run.id] || [];
            if (answers.length !== run.questions.length || answers.some(answer => !answer.result)) {
              setError('Responda todas as perguntas antes de enviar.'); return;
            }
            void request(`/franchise-checklists/runs/${run.id}/submit`, { answers });
          }}>Enviar para validação</button>
        </div>}
        {run.answers && <ol className="space-y-1 text-sm dark:text-slate-200">{run.questions.map((question, index) => <li key={index}>{question}: {({ yes: 'Sim', no: 'Não', na: 'Não se aplica' } as Record<string, string>)[run.answers![index].result] || 'Sem resposta'}{run.answers![index].comment && ` · ${run.answers![index].comment}`}</li>)}</ol>}
        <FranchiseEvidence type="checklist" parentId={run.id} readOnly={run.status === 'completed' || (!manager && run.status === 'validation')} />
        {manager && run.status === 'validation' && <button type="button" disabled={pending} className={button} onClick={() => void request(`/franchise-checklists/runs/${run.id}/validate`)}>Validar vistoria</button>}
      </article>) : <p className="rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">Nenhuma vistoria agendada.</p>}
    </div>
  </section>;
}
