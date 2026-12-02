import { useCallback, useEffect, useState } from 'react';
import type { StoreConfig, User } from '../../../shared/types';
import { apiFetch, fetchStoresFromDb } from '../../../utils/api';

type Lesson = { id: string; title: string; content: string; videoUrl: string; position: number };
type Course = { id: string; title: string; description: string; availableAt: string; durationMinutes: number; storeIds: string[]; lessons: Lesson[]; completedLessonIds: string[] };
type DraftLesson = { title: string; content: string; videoUrl: string };
const emptyLesson = (): DraftLesson => ({ title: '', content: '', videoUrl: '' });
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

export function FranchiseUniversityPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' || (currentUser.role === 'diretoria' && currentUser.permissions?.['nav:franchise_university'] !== false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [stores, setStores] = useState<StoreConfig[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [availableAt, setAvailableAt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('0');
  const [storeIds, setStoreIds] = useState<string[]>([]);
  const [lessons, setLessons] = useState<DraftLesson[]>([emptyLesson()]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const reload = useCallback(async () => {
    try {
      const response = await apiFetch('/franchise-university/courses');
      setCourses(await response.json() as Course[]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os cursos.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); if (manager) void fetchStoresFromDb().then(items => setStores(items.filter(item => item.active))).catch(() => setError('Não foi possível carregar as unidades.')); }, [reload, manager]);
  const create = async (event: React.FormEvent) => {
    event.preventDefault(); setPending(true); setError(''); setNotice('');
    try {
      await apiFetch('/franchise-university/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, availableAt, durationMinutes: Number(durationMinutes), storeIds, lessons }),
      });
      setTitle(''); setDescription(''); setAvailableAt(''); setDurationMinutes('0'); setStoreIds([]); setLessons([emptyLesson()]);
      await reload(); setNotice('Curso cadastrado.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível cadastrar o curso.'); }
    finally { setPending(false); }
  };
  const complete = async (courseId: string, lessonId: string) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(`/franchise-university/courses/${courseId}/lessons/${lessonId}/complete`, { method: 'POST' });
      await reload(); setNotice('Progresso registrado.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível registrar o progresso.'); }
    finally { setPending(false); }
  };
  const updateLesson = (index: number, update: Partial<DraftLesson>) => setLessons(previous => previous.map((lesson, i) => i === index ? { ...lesson, ...update } : lesson));

  return <section className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6" aria-labelledby="university-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="university-title" className="text-2xl font-bold">Universidade Corporativa · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Cursos para as unidades e progresso por colaborador.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={create} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h2 className="font-bold dark:text-white">Novo curso</h2>
      <label className="block text-sm dark:text-white">Nome<input required maxLength={160} className={input} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label className="block text-sm dark:text-white">Descrição<textarea maxLength={5000} className={input} value={description} onChange={event => setDescription(event.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm dark:text-white">Disponível a partir de<input required type="date" className={input} value={availableAt} onChange={event => setAvailableAt(event.target.value)} /></label>
        <label className="text-sm dark:text-white">Duração estimada (min)<input required type="number" min="0" max="100000" className={input} value={durationMinutes} onChange={event => setDurationMinutes(event.target.value)} /></label></div>
      <fieldset className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><legend className="text-sm font-semibold dark:text-white">Unidades destinatárias (vazio = toda a rede)</legend><div className="grid gap-2 sm:grid-cols-2">{stores.map(store => <label key={store.id} className="flex gap-2 text-sm dark:text-white"><input type="checkbox" checked={storeIds.includes(store.id)} onChange={() => setStoreIds(previous => previous.includes(store.id) ? previous.filter(id => id !== store.id) : [...previous, store.id])} />{store.name}</label>)}</div></fieldset>
      <fieldset className="space-y-3"><legend className="font-semibold dark:text-white">Aulas</legend>{lessons.map((lesson, index) => <div key={index} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <label className="block text-sm dark:text-white">Título da aula {index + 1}<input required maxLength={160} className={input} value={lesson.title} onChange={event => updateLesson(index, { title: event.target.value })} /></label>
        <label className="block text-sm dark:text-white">Conteúdo<textarea maxLength={10000} className={input} value={lesson.content} onChange={event => updateLesson(index, { content: event.target.value })} /></label>
        <label className="block text-sm dark:text-white">Link HTTPS para vídeo (opcional)<input type="url" className={input} value={lesson.videoUrl} onChange={event => updateLesson(index, { videoUrl: event.target.value })} /></label>
        <button type="button" disabled={lessons.length === 1} className="text-sm text-rose-700 disabled:opacity-50" onClick={() => setLessons(previous => previous.filter((_, i) => i !== index))}>Remover aula</button>
      </div>)}<button type="button" disabled={lessons.length >= 50} className="text-sm font-semibold text-emerald-700" onClick={() => setLessons(previous => [...previous, emptyLesson()])}>+ Aula</button></fieldset>
      <button disabled={pending} className={button}>Criar curso</button>
    </form>}
    <div className="space-y-4"><h2 className="text-lg font-bold dark:text-white">Cursos</h2>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : !courses.length ? <p className="rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">Nenhum curso disponível.</p> : courses.map(course => <article key={course.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <h3 className="font-bold dark:text-white">{course.title}</h3><p className="text-xs text-slate-500">{course.lessons.length} aulas · {course.durationMinutes} min · disponível desde {course.availableAt}</p>
        {course.description && <p className="whitespace-pre-wrap text-sm dark:text-slate-200">{course.description}</p>}
        {!manager && <p className="text-sm font-semibold text-emerald-700">{course.completedLessonIds.length} / {course.lessons.length} aulas concluídas</p>}
        <ol className="space-y-2">{course.lessons.map(lesson => <li key={lesson.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <h4 className="text-sm font-semibold dark:text-white">{lesson.position}. {lesson.title}</h4>
          {lesson.content && <p className="mt-2 whitespace-pre-wrap text-sm dark:text-slate-200">{lesson.content}</p>}
          {lesson.videoUrl && <a href={lesson.videoUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-semibold text-emerald-700 underline">Abrir vídeo</a>}
          {!manager && <button type="button" disabled={pending || course.completedLessonIds.includes(lesson.id)} className={`mt-3 block ${button}`} onClick={() => void complete(course.id, lesson.id)}>{course.completedLessonIds.includes(lesson.id) ? 'Concluída' : 'Marcar aula como concluída'}</button>}
        </li>)}</ol>
      </article>)}
    </div>
  </section>;
}
