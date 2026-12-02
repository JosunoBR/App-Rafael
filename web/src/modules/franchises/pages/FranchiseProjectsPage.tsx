import { useCallback, useEffect, useState } from 'react';
import type { StoreConfig, User } from '../../../shared/types';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';
import { FranchiseEvidence } from './FranchiseEvidence';

type Task = { id: string; title: string; dueDate: string | null; status: 'open' | 'submitted' | 'approved'; completionNote: string; assignedTo: string | null };
type Project = { id: string; name: string; description: string; storeName: string; status: 'active' | 'completed'; tasks: Task[] };
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const label: Record<Task['status'], string> = { open: 'Aberta', submitted: 'Aguardando aprovação', approved: 'Aprovada' };

export function FranchiseProjectsPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' || (currentUser.role === 'diretoria' && currentUser.permissions?.['nav:franchise_implementation'] !== false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [storeId, setStoreId] = useState('');
  const [taskTitle, setTaskTitle] = useState<Record<string, string>>({});
  const [taskDue, setTaskDue] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      const response = await apiFetch('/franchise-projects');
      setProjects(await response.json() as Project[]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os projetos.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); if (manager) void fetchStoresFromDb().then(items => setStores(items.filter(item => item.active))).catch(() => setError('Não foi possível carregar as unidades.')); }, [reload, manager]);
  const post = async (route: string, data: unknown = {}) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(`/franchise-projects${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      await reload(); setNotice('Alteração salva no projeto.'); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.'); return false; }
    finally { setPending(false); }
  };
  const createProject = async (event: React.FormEvent) => {
    event.preventDefault(); if (await post('', { name, description, storeId })) { setName(''); setDescription(''); setStoreId(''); }
  };
  const addTask = async (event: React.FormEvent, projectId: string) => {
    event.preventDefault(); if (await post(`/${projectId}/tasks`, { title: taskTitle[projectId], dueDate: taskDue[projectId] || null })) {
      setTaskTitle(previous => ({ ...previous, [projectId]: '' })); setTaskDue(previous => ({ ...previous, [projectId]: '' }));
    }
  };
  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="projects-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="projects-title" className="text-2xl font-bold">Implantação de Unidades · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Planos de abertura com tarefas, prazos e aprovação.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={createProject} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2">
      <h2 className="font-bold dark:text-white sm:col-span-2">Novo projeto</h2>
      <label className="text-sm dark:text-white">Nome<input required maxLength={160} className={input} value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Unidade<select required className={input} value={storeId} onChange={event => setStoreId(event.target.value)}><option value="">Selecione</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label className="text-sm dark:text-white sm:col-span-2">Descrição<textarea maxLength={5000} className={input} value={description} onChange={event => setDescription(event.target.value)} /></label>
      <button disabled={pending || !stores.length} className={button}>Criar projeto</button>
    </form>}
    <div className="space-y-4"><h2 className="text-lg font-bold dark:text-white">Projetos e tarefas</h2>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : !projects.length ? <p className="rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">Nenhum projeto disponível.</p> : projects.map(project => <article key={project.id} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold dark:text-white">{project.name} · {project.storeName}</h3><span className="text-sm text-emerald-700">{project.status === 'active' ? 'Em andamento' : 'Concluído'}</span></div>
        {project.description && <p className="whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{project.description}</p>}
        <div className="space-y-3">{project.tasks.map(task => <div key={task.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold dark:text-white">{task.title}{task.dueDate ? ` · até ${task.dueDate}` : ''}</p><span className="text-xs text-emerald-700">{label[task.status]}</span></div>
          {task.completionNote && <p className="mt-2 whitespace-pre-wrap text-sm dark:text-slate-200">Registro: {task.completionNote}</p>}
          {project.status === 'active' && task.status === 'open' && (manager || !task.assignedTo || task.assignedTo === currentUser.id) && <div className="mt-3 space-y-2"><label className="block text-sm dark:text-white">Registro de conclusão<textarea maxLength={5000} className={input} value={notes[task.id] || ''} onChange={event => setNotes(previous => ({ ...previous, [task.id]: event.target.value }))} /></label>
            <button type="button" disabled={pending || !notes[task.id]?.trim()} className={button} onClick={() => void post(`/${project.id}/tasks/${task.id}/submit`, { note: notes[task.id] })}>Enviar para aprovação</button></div>}
          {manager && project.status === 'active' && task.status === 'submitted' && <button type="button" disabled={pending} className={`mt-3 ${button}`} onClick={() => void post(`/${project.id}/tasks/${task.id}/approve`)}>Aprovar tarefa</button>}
          <FranchiseEvidence type="project_task" parentId={task.id} readOnly={project.status === 'completed'} />
        </div>)}</div>
        {manager && project.status === 'active' && <><form onSubmit={event => void addTask(event, project.id)} className="grid gap-2 border-t border-slate-200 pt-4 sm:grid-cols-[1fr_auto_auto] dark:border-slate-700">
          <input required maxLength={200} aria-label="Nova tarefa" placeholder="Nova tarefa" className={input} value={taskTitle[project.id] || ''} onChange={event => setTaskTitle(previous => ({ ...previous, [project.id]: event.target.value }))} />
          <input type="date" aria-label="Prazo da tarefa" className={input} value={taskDue[project.id] || ''} onChange={event => setTaskDue(previous => ({ ...previous, [project.id]: event.target.value }))} />
          <button disabled={pending} className={button}>Adicionar tarefa</button></form>
          <button type="button" disabled={pending || !project.tasks.length || project.tasks.some(task => task.status !== 'approved')} className={button} onClick={() => void post(`/${project.id}/complete`)}>Concluir projeto</button></>}
      </article>)}
    </div>
  </section>;
}
