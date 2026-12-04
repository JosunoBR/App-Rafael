import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { apiFetch } from '../../../utils/api';
import type { StoreCashBalance } from '../types/unitsCash.types';

type Snapshot = { rows: StoreCashBalance[]; asOfDate: string; loading: boolean; error: string };
type Entry = { snapshot: Snapshot; listeners: Set<() => void>; request?: Promise<void> };
type Store = { id: string; name: string; shortName?: string | null };
type Expense = { id: string; description: string; amountCents: number; movementType: 'despesa' | 'deposito' | 'vale_funcionario' | 'pagamento' | null };
type Movement = { id: string; closingDate: string; cashCents: number; submittedByName: string | null; memo: string | null; updatedAt: string; expenses: Expense[] };
type Position = { storeId: string; referenceDate: string | null; referenceCents: number; balanceCents: number; movements: Movement[] };
type Discrepancy = { storeId: string; eventDate: string; source: string; amountCents: number; reversedAt: string | null };
type Overview = { asOfDate: string; stores: Position[]; discrepancies: Discrepancy[] };

const CASH_WITHDRAWAL_TYPES = new Set(['deposito', 'vale_funcionario', 'pagamento']);
const entriesByUser = new Map<string, Entry>();

function getEntry(key: string): Entry {
  let entry = entriesByUser.get(key);
  if (!entry) {
    entry = { snapshot: { rows: [], asOfDate: '', loading: true, error: '' }, listeners: new Set() };
    entriesByUser.set(key, entry);
  }
  return entry;
}

function publish(entry: Entry, snapshot: Snapshot) {
  entry.snapshot = snapshot;
  entry.listeners.forEach(listener => listener());
}

async function refresh(entry: Entry) {
  if (entry.request) return entry.request;
  entry.request = (async () => {
    try {
      const [stores, overview] = await Promise.all([
        apiFetch('/config/stores').then(response => response.json() as Promise<Store[]>),
        apiFetch('/store-closings/cash-overview').then(response => response.json() as Promise<Overview>),
      ]);
      const positions = new Map(overview.stores.map(position => [position.storeId, position]));
      const rows: StoreCashBalance[] = stores.map(store => {
        const position = positions.get(store.id);
        if (!position) throw new Error(`Unidade ${store.id} sem saldo retornado pela API.`);
        const movements = position.movements.map(row => {
          const expenses = row.expenses.map(expense => ({ id: expense.id, descricao: expense.description,
            valor: expense.amountCents / 100, tipo: expense.movementType ?? 'despesa', categoria: 'outros' as const }));
          const totalDespesas = expenses.filter(expense => expense.tipo === 'despesa').reduce((sum, expense) => sum + expense.valor, 0);
          const sangriaDia = expenses.filter(expense => CASH_WITHDRAWAL_TYPES.has(expense.tipo)).reduce((sum, expense) => sum + expense.valor, 0);
          return { data: row.closingDate, dataFormatada: row.closingDate.split('-').reverse().join('/'),
            diaSemana: '', entradaDinheiro: row.cashCents / 100, despesas: expenses, totalDespesas, sangriaDia,
            saldoLiquidoDia: row.cashCents / 100 - totalDespesas - sangriaDia,
            responsavel: row.submittedByName || '', memorando: row.memo || '' };
        });
        const totalEntradasDinheiro = movements.reduce((sum, movement) => sum + movement.entradaDinheiro, 0);
        const totalDespesas = movements.reduce((sum, movement) => sum + movement.totalDespesas, 0);
        const totalSangrias = movements.reduce((sum, movement) => sum + movement.sangriaDia, 0);
        const totalDivergencias = (overview.discrepancies || []).filter(item => item.storeId === store.id && item.source === 'dinheiro' && !item.reversedAt && item.eventDate > (position.referenceDate || '')).reduce((sum,item) => sum + item.amountCents / 100, 0);
        return { lojaId: store.id, lojaCodigo: store.shortName || '', lojaNome: store.name,
          cidade: '', responsavel: '', saldoReferencia: position.referenceCents / 100,
          dataReferencia: position.referenceDate, totalEntradasDinheiro, totalDespesas,
          totalSangrias, totalDivergencias, saldoAtualEmCaixa: position.balanceCents / 100,
          ultimaAtualizacao: position.movements[0]?.updatedAt || '', movimentacoes: movements };
      });
      publish(entry, { rows, asOfDate: overview.asOfDate, loading: false, error: '' });
    } catch {
      publish(entry, { ...entry.snapshot, loading: false, error: 'Não foi possível carregar o caixa das unidades.' });
    } finally { entry.request = undefined; }
  })();
  return entry.request;
}

// Current position is shared per user and refreshed after approvals and on focus.
export function useStoreCashBalances(userId?: string) {
  const entry = useMemo(() => getEntry(userId ?? 'default'), [userId]);
  const subscribe = useCallback((listener: () => void) => { entry.listeners.add(listener); return () => { entry.listeners.delete(listener); }; }, [entry]);
  const snapshot = useSyncExternalStore(subscribe, () => entry.snapshot, () => entry.snapshot);
  const reload = useCallback(() => refresh(entry), [entry]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 15000);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [reload]);
  return { ...snapshot, reload };
}
