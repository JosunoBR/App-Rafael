import { PurchaseOrder, OrderStatus, Supplier, FiscalConfig, FiscalPreset, StoreConfig, Product, User, CentralStockItem, SeparationPreset, PaymentCondition, FinancialEntry, FinancialSummary, DistributionAuditLog, FinancialAuditLog, AvariaRecord } from '../shared/types';
import { API_BASE_URL } from './config';
import { getNextOrderNumber } from './storage';

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;
  code?: string;
  suggestedNextNumber?: string;
  conflictDetails?: any;
  suggestedNextCode?: string;
  conflictProduct?: any;
  lastModifier?: string;
  lastModifiedAt?: string;
  currentVersion?: number;
  incomingVersion?: number;

  constructor(
    message: string, 
    status: number = 0, 
    isNetworkError: boolean = false, 
    extra?: { 
      code?: string; 
      suggestedNextNumber?: string; 
      conflictDetails?: any;
      suggestedNextCode?: string;
      conflictProduct?: any;
      lastModifier?: string;
      lastModifiedAt?: string;
      currentVersion?: number;
      incomingVersion?: number;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
    if (extra?.code) this.code = extra.code;
    if (extra?.suggestedNextNumber) this.suggestedNextNumber = extra.suggestedNextNumber;
    if (extra?.conflictDetails) this.conflictDetails = extra.conflictDetails;
    if (extra?.suggestedNextCode) this.suggestedNextCode = extra.suggestedNextCode;
    if (extra?.conflictProduct) this.conflictProduct = extra.conflictProduct;
    if (extra?.lastModifier) this.lastModifier = extra.lastModifier;
    if (extra?.lastModifiedAt) this.lastModifiedAt = extra.lastModifiedAt;
    if (extra?.currentVersion !== undefined) this.currentVersion = extra.currentVersion;
    if (extra?.incomingVersion !== undefined) this.incomingVersion = extra.incomingVersion;
  }
}

export function isOfflineError(err: any): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof ApiError && err.isNetworkError) return true;
  if (err?.name === 'TypeError' && err?.message?.toLowerCase().includes('fetch')) return true;
  if (err?.message?.toLowerCase().includes('failed to fetch')) return true;
  if (err?.message?.toLowerCase().includes('networkerror')) return true;
  return false;
}

export function isJwtExpired(token: string): boolean {
  if (!token) return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1]));
    if (!payload.exp) return false;
    return Date.now() >= payload.exp * 1000;
  } catch {
    return false;
  }
}

export async function verifyServerSession(): Promise<{ valid: boolean; user?: User; expired?: boolean }> {
  try {
    const raw = localStorage.getItem('mega12_user');
    if (raw) {
      const localUser = JSON.parse(raw);
      if (localUser?.token && isJwtExpired(localUser.token)) {
        return { valid: false, expired: true };
      }
    }
    const res = await apiFetch('/auth/me');
    if (res.ok) {
      const data = await res.json();
      return { valid: true, user: data.user };
    }
  } catch {}

  try {
    const raw = localStorage.getItem('mega12_user');
    if (raw) {
      const localUser = JSON.parse(raw);
      if (localUser?.token && !isJwtExpired(localUser.token)) {
        return { valid: true, user: localUser };
      }
      return { valid: false, expired: true };
    }
  } catch {}
  return { valid: false };
}

function getAuthHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extraHeaders };
  try {
    const raw = localStorage.getItem('mega12_user');
    if (raw) {
      const user = JSON.parse(raw);
      if (user?.token) {
        headers['Authorization'] = `Bearer ${user.token}`;
      }
    }
  } catch {}
  return headers;
}

const mutationRequestsInFlight = new Map<string, Promise<Response>>();
const recentMutationKeys = new Map<string, { key: string; expiresAt: number }>();

function simpleHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function getMutationKey(signature: string): string {
  const now = Date.now();
  const recent = recentMutationKeys.get(signature);
  if (recent && recent.expiresAt > now) return recent.key;

  const key = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `op_${now}_${Math.random().toString(36).slice(2)}`;
  recentMutationKeys.set(signature, { key, expiresAt: now + 60_000 });
  return key;
}

export async function apiFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
  const headers = getAuthHeaders(options.headers as Record<string, string> || {});
  const method = String(options.method || 'GET').toUpperCase();
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const mutationSignature = isMutation ? `${method}:${url}:${simpleHash(String(options.body || ''))}` : '';

  if (isMutation) {
    headers['Idempotency-Key'] = headers['Idempotency-Key'] || getMutationKey(mutationSignature);
    const pending = mutationRequestsInFlight.get(mutationSignature);
    if (pending) return (await pending).clone();
  }
  
  const performRequest = async (): Promise<Response> => {
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      let errorMessage = `Erro HTTP ${res.status}`;
      let errorData: any = null;
      try {
        errorData = await res.json();
        if (errorData?.error) errorMessage = errorData.error;
        else if (errorData?.message) errorMessage = errorData.message;
      } catch {}

      if (res.status === 401) {
        errorMessage = errorData?.error || errorData?.message || 'Sessão expirada ou não autenticada no servidor. Faça login novamente.';
        const sentToken = headers['Authorization'];
        if (sentToken && typeof window !== 'undefined') {
          const currentToken = getAuthHeaders()['Authorization'];
          if (currentToken === sentToken) {
            localStorage.removeItem('mega12_user');
            window.dispatchEvent(new CustomEvent('auth:session_expired', { detail: { message: errorMessage } }));
          }
        }
      } else if (res.status === 403) {
        errorMessage = errorData?.error || errorData?.message || 'Acesso negado: seu usuário não tem permissão para esta operação.';
      }

      throw new ApiError(errorMessage, res.status, false, {
        code: errorData?.code,
        suggestedNextNumber: errorData?.suggestedNextNumber,
        conflictDetails: errorData?.conflictDetails,
        suggestedNextCode: errorData?.suggestedNextCode,
        conflictProduct: errorData?.conflictProduct,
        lastModifier: errorData?.lastModifier,
        lastModifiedAt: errorData?.lastModifiedAt,
        currentVersion: errorData?.currentVersion,
        incomingVersion: errorData?.incomingVersion
      });
    }
    return res;
  };

  const requestPromise = performRequest();
  if (isMutation) mutationRequestsInFlight.set(mutationSignature, requestPromise);

  try {
    const response = await requestPromise;
    return isMutation ? response.clone() : response;
  } catch (err: any) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(
      'Não foi possível conectar ao servidor. Verifique sua conexão ou se o servidor está ativo.',
      0,
      true
    );
  } finally {
    if (isMutation) mutationRequestsInFlight.delete(mutationSignature);
  }
}

export async function fetchHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE_URL}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

// PRODUTOS COM FOTOS
export async function fetchProductsFromDb(): Promise<Product[]> {
  const res = await apiFetch('/products');
  return res.json();
}

export async function fetchNextProductCodeFromDb(): Promise<string> {
  const res = await apiFetch('/products/next-code');
  const data = await res.json();
  return data.nextCode || 'PRD-001';
}

export async function saveProductToDb(
  product: Product,
  options: { autoAssignNextOnConflict?: boolean } = {}
): Promise<{ product?: Product; message?: string }> {
  const payload = {
    ...product,
    autoAssignNextOnConflict: Boolean(options.autoAssignNextOnConflict)
  };
  const res = await apiFetch('/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json().catch(() => ({ product }));
}

export async function saveProductsBatchToDb(products: Product[]): Promise<void> {
  await apiFetch('/products/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(products)
  });
}

export async function deleteProductFromDb(id: string): Promise<void> {
  await apiFetch(`/products/${id}`, {
    method: 'DELETE'
  });
}

// FORNECEDORES
export async function fetchSuppliersFromDb(): Promise<Supplier[]> {
  const res = await apiFetch('/suppliers');
  return res.json();
}

export async function saveSupplierToDb(supplier: Supplier): Promise<void> {
  await apiFetch('/suppliers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(supplier)
  });
}

export async function deleteSupplierFromDb(id: string): Promise<void> {
  await apiFetch(`/suppliers/${id}`, {
    method: 'DELETE'
  });
}

// PEDIDOS DE COMPRA
export async function fetchOrdersFromDb(): Promise<PurchaseOrder[]> {
  const res = await apiFetch('/orders');
  return res.json();
}

export async function fetchOrderByIdFromDb(orderId: string): Promise<PurchaseOrder> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}`);
  const data = await res.json();
  return data.order || data;
}

export interface OrderVersionInfo {
  id: string;
  numeroPedido: string;
  version: number;
  status: string;
  boletosLiberados: boolean;
  updatedAt: string;
  lastModifier: string | null;
  lastModifiedAt: string | null;
}

export interface OrderViewerInfo {
  userId: string;
  userName: string;
  userRole: string;
  lastSeenAt: number;
}

export interface OrderPresenceResponse {
  activeViewers: OrderViewerInfo[];
  currentVersion: number;
  lastModifiedById: string | null;
  lastModifiedByName: string | null;
  lastModifiedAt: string | null;
}

export async function checkOrderVersionInDb(orderId: string): Promise<OrderVersionInfo> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/version-check`);
  return res.json();
}

export async function sendOrderPresencePing(orderId: string): Promise<OrderPresenceResponse> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/presence`, {
    method: 'POST'
  });
  return res.json();
}

export function sendOrderPresenceLeave(orderId: string, userId?: string): void {
  if (!orderId) return;
  const url = `${API_BASE_URL}/orders/${encodeURIComponent(orderId)}/presence/leave`;
  const payload = JSON.stringify({ userId: userId || '' });

  // Tenta navigator.sendBeacon para garantia de entrega em fechamento de aba
  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      const sent = navigator.sendBeacon(url, blob);
      if (sent) return;
    } catch {}
  }

  // Fallback com fetch keepalive
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true
  }).catch(() => {});
}

export interface SaveOrderResult {
  success: boolean;
  message?: string;
  order: PurchaseOrder;
  numberReassigned?: boolean;
  originalNumber?: string;
  newNumber?: string;
  warnings?: any[];
}

export interface ImportOrderPackageResult extends SaveOrderResult {
  supplier: Supplier;
  products: Product[];
}

export async function importOrderPackageToDb(
  order: PurchaseOrder,
  supplier: Supplier,
  products: Product[]
): Promise<ImportOrderPackageResult> {
  const res = await apiFetch('/orders/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order, supplier, products })
  });
  const data = await res.json();
  if (!data?.order || !data?.supplier || !Array.isArray(data?.products)) {
    throw new Error('O servidor retornou uma resposta incompleta para a importação.');
  }
  return data as ImportOrderPackageResult;
}

export async function saveOrderToDb(
  order: PurchaseOrder, 
  options: { autoAssignNextOnConflict?: boolean; forceOverwrite?: boolean; isProductInfoUpdate?: boolean } = { autoAssignNextOnConflict: true }
): Promise<SaveOrderResult> {
  const payload = {
    ...order,
    autoAssignNextOnConflict: options.autoAssignNextOnConflict !== false,
    forceOverwrite: Boolean(options.forceOverwrite),
    isProductInfoUpdate: Boolean(options.isProductInfoUpdate)
  };

  try {
    const res = await apiFetch('/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({ success: true, order }));
    return {
      success: data.success !== false,
      message: data.message,
      order: data.order || order,
      numberReassigned: Boolean(data.numberReassigned),
      originalNumber: data.originalNumber,
      newNumber: data.newNumber,
      warnings: data.warnings || []
    };
  } catch (err: any) {
    const isOrderNumberConflict = err instanceof ApiError && (
      err.code === 'ORDER_NUMBER_CONFLICT' || 
      err.code === 'ORDER_DUPLICATE_NUMBER' ||
      (!err.code && err.status === 409 && (err.message?.toLowerCase().includes('número') || err.suggestedNextNumber))
    );
    if (isOrderNumberConflict && (options.autoAssignNextOnConflict !== false)) {
      // Recuperação resiliente em caso de concorrência exclusivamente com o número do pedido
      const nextNum = err.suggestedNextNumber || await fetchNextOrderNumberFromDb().catch(() => getNextOrderNumber());
      if (nextNum && nextNum !== order.header.numeroPedido) {
        console.warn(`[Auto-Recovery] Conflito de pedido detectado para ${order.header.numeroPedido}. Tentando salvar automaticamente com ${nextNum}...`);
        const recoveredOrder: PurchaseOrder = {
          ...order,
          header: {
            ...order.header,
            numeroPedido: nextNum
          }
        };
        const retryRes = await apiFetch('/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(recoveredOrder)
        });
        const retryData = await retryRes.json().catch(() => ({ success: true, order: recoveredOrder }));
        return {
          success: true,
          message: `Concorrência resolvida: Pedido salvo como ${nextNum} (o número original ${order.header.numeroPedido} já estava em uso).`,
          order: retryData.order || recoveredOrder,
          numberReassigned: true,
          originalNumber: order.header.numeroPedido,
          newNumber: nextNum
        };
      }
    }
    throw err;
  }
}

export async function deleteOrderFromDb(
  orderId: string,
  authPayload?: { directorEmail?: string; directorPassword?: string; reason?: string }
): Promise<any> {
  const res = await apiFetch(`/orders/${orderId}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: authPayload ? JSON.stringify(authPayload) : undefined
  });
  return await res.json().catch(() => ({ success: true }));
}

export async function duplicateOrderInDb(orderId: string): Promise<PurchaseOrder> {
  const idempotencyKey = `dup_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const res = await apiFetch(`/orders/${orderId}/duplicate`, {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey
    }
  });
  const data = await res.json();
  return data.order;
}

export async function updateInstallmentInDb(
  orderId: string, 
  installment: any
): Promise<void> {
  await apiFetch(`/orders/${orderId}/installment`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(installment)
  });
}

export async function confirmReceiptInDb(
  orderId: string,
  payload: {
    dataRecebimento: string;
    recebidoPor?: string;
    numeroNotaFiscal?: string;
    valorNotaFiscal?: number;
    autorizarBoletos?: boolean;
    expectedVersion?: number;
  }
): Promise<any> {
  const res = await apiFetch(`/orders/${orderId}/confirm-receipt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function correctReceiptInvoiceInDb(
  orderId: string,
  payload: {
    numeroNotaFiscal: string;
    motivo: string;
    password: string;
    expectedVersion?: number;
  }
): Promise<any> {
  const res = await apiFetch(`/orders/${orderId}/receipt-invoice`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function authorizeFinancialInDb(orderId: string): Promise<any> {
  const res = await apiFetch(`/orders/${orderId}/authorize-financial`, {
    method: 'POST'
  });
  return res.json();
}

export async function fetchStoresFromDb(): Promise<StoreConfig[]> {
  const res = await apiFetch('/config/stores');
  return res.json();
}

export async function saveStoresToDb(stores: StoreConfig[]): Promise<StoreConfig[]> {
  const res = await apiFetch('/config/stores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(stores)
  });
  return res.json();
}

// MODELOS / PRESETS DE SEPARAÇÃO DE LOJAS (SAVES)
export async function fetchSeparationPresetsFromDb(): Promise<SeparationPreset[]> {
  const res = await apiFetch('/separation-presets');
  return res.json();
}

export async function saveSeparationPresetToDb(preset: SeparationPreset): Promise<SeparationPreset> {
  const res = await apiFetch('/separation-presets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preset)
  });
  return res.json();
}

export async function deleteSeparationPresetFromDb(id: string): Promise<void> {
  await apiFetch(`/separation-presets/${id}`, {
    method: 'DELETE'
  });
}

export async function setDefaultSeparationPresetInDb(id: string, preset?: SeparationPreset): Promise<SeparationPreset[]> {
  try {
    const res = await apiFetch(`/separation-presets/${id}/set-default`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: preset ? JSON.stringify(preset) : undefined
    });
    const data = await res.json();
    if (Array.isArray(data?.presets)) return data.presets;
  } catch (err: any) {
    // Se a rota customizada der 404 ou o preset ainda não existia no backend,
    // garantimos a persistência e marcação como padrão via POST /separation-presets
    if (preset) {
      await saveSeparationPresetToDb({ ...preset, isDefault: true });
      return await fetchSeparationPresetsFromDb();
    }
    throw err;
  }
  return await fetchSeparationPresetsFromDb();
}

// MODELOS / PRESETS DE ENGENHARIA FISCAL (SAVES)
export async function fetchFiscalPresetsFromDb(): Promise<FiscalPreset[]> {
  const res = await apiFetch('/fiscal-presets');
  return res.json();
}

export async function saveFiscalPresetToDb(preset: FiscalPreset): Promise<FiscalPreset> {
  const res = await apiFetch('/fiscal-presets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preset)
  });
  return res.json();
}

export async function deleteFiscalPresetFromDb(id: string): Promise<void> {
  await apiFetch(`/fiscal-presets/${id}`, {
    method: 'DELETE'
  });
}

// ESTOQUE DO DEPÓSITO CENTRAL (CD MATRIZ)
export async function fetchStockFromDb(): Promise<CentralStockItem[]> {
  const res = await apiFetch('/stock');
  return res.json();
}

export async function saveStockItemToDb(item: CentralStockItem): Promise<CentralStockItem> {
  const res = await apiFetch('/stock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item)
  });
  return res.json();
}

export async function updateStockBalanceInDb(
  id: string, 
  deltaUnidades: number, 
  localizacaoGalpao?: string
): Promise<CentralStockItem> {
  const res = await apiFetch(`/stock/${id}/balance`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deltaUnidades, localizacaoGalpao })
  });
  return res.json();
}

export async function deleteStockItemFromDb(id: string): Promise<void> {
  await apiFetch(`/stock/${id}`, {
    method: 'DELETE'
  });
}

export async function clearAllStockFromDb(): Promise<void> {
  await apiFetch('/stock/clear/all', {
    method: 'DELETE'
  });
}

export async function fetchFiscalConfigFromDb(): Promise<FiscalConfig> {
  try {
    const res = await apiFetch('/config/fiscal');
    return await res.json();
  } catch {
    return {
      icmsAliquota: 0.11,
      ipiAliquota: 0.00,
      pisCofinsAliquota: 0.03,
      custosFixos: 0.26,
      creditoEntradaICMS: 0.195
    };
  }
}

export async function saveFiscalConfigToDb(config: FiscalConfig): Promise<void> {
  await apiFetch('/config/fiscal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config)
  });
}

export async function fetchNextOrderNumberFromDb(): Promise<string> {
  try {
    const res = await apiFetch('/orders/next-number');
    const data = await res.json();
    if (data?.nextNumber) return data.nextNumber;
  } catch {}

  try {
    const res = await apiFetch('/orders');
    const orders: PurchaseOrder[] = await res.json();
    if (!orders || orders.length === 0) return 'PED-0001';

    let maxNum = 0;
    orders.forEach(o => {
      const match = (o.header?.numeroPedido || '').match(/(\d+)/);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });

    return `PED-${String(maxNum + 1).padStart(4, '0')}`;
  } catch {
    return getNextOrderNumber();
  }
}

export async function checkOrderNumberInDb(numero: string, excludeId?: string): Promise<{ available: boolean; message: string }> {
  try {
    const query = excludeId ? `?excludeId=${encodeURIComponent(excludeId)}` : '';
    const res = await apiFetch(`/orders/check-numero/${encodeURIComponent(numero)}${query}`);
    return await res.json();
  } catch {
    return { available: true, message: 'Não foi possível validar online' };
  }
}

export async function fetchUsersFromDb(): Promise<User[]> {
  const res = await apiFetch('/users');
  return res.json();
}

export async function saveUserToDb(user: Partial<User> & { senha?: string }): Promise<User> {
  const isUpdate = Boolean(user.id);
  const url = isUpdate ? `/users/${user.id}` : '/users';
  const method = isUpdate ? 'PUT' : 'POST';

  const res = await apiFetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(user)
  });
  return res.json();
}

export async function deleteUserFromDb(id: string): Promise<void> {
  await apiFetch(`/users/${id}`, {
    method: 'DELETE'
  });
}

export async function saveUserPermissionsInDb(userId: string, permissions: Record<string, boolean>): Promise<User> {
  const res = await apiFetch(`/users/${userId}/permissions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions })
  });
  return res.json();
}

// Condições de Pagamento
export async function fetchPaymentConditionsFromDb(activeOnly: boolean = false): Promise<PaymentCondition[]> {
  const query = activeOnly ? '?active=true' : '';
  const res = await apiFetch(`/payment-conditions${query}`);
  return res.json();
}

export async function savePaymentConditionToDb(condition: Partial<PaymentCondition>): Promise<PaymentCondition> {
  const res = await apiFetch('/payment-conditions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(condition)
  });
  return res.json();
}

export async function deletePaymentConditionFromDb(id: string): Promise<void> {
  await apiFetch(`/payment-conditions/${id}`, {
    method: 'DELETE'
  });
}

// -------------------------------------------------------------
// GESTÃO FINANCEIRA ERP & CONTAS A PAGAR
// -------------------------------------------------------------

export interface FinancialFilters {
  month?: string;
  year?: string;
  startDate?: string;
  endDate?: string;
  storeId?: string;
  lojaNome?: string;
  categoria?: string;
  status?: string;
  tipo?: string;
  search?: string;
  empresa?: string;
  statusPrevisao?: string;
  formaPagamento?: string;
}

export async function fetchFinancialEntriesFromDb(filters: FinancialFilters = {}): Promise<FinancialEntry[]> {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      params.append(k, String(v));
    }
  });
  const queryString = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`/financial/entries${queryString}`);
  const json = await res.json();
  return json.data || [];
}

export async function fetchFinancialSummaryFromDb(filters: FinancialFilters = {}): Promise<FinancialSummary> {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      params.append(k, String(v));
    }
  });
  const queryString = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`/financial/summary${queryString}`);
  const json = await res.json();
  return json.data;
}

export async function saveFinancialEntryToDb(entryData: any): Promise<FinancialEntry | FinancialEntry[]> {
  const isUpdate = Boolean(entryData.id);
  const url = isUpdate ? `/financial/entries/${entryData.id}` : '/financial/entries';
  const method = isUpdate ? 'PUT' : 'POST';

  const res = await apiFetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entryData)
  });
  const json = await res.json();
  return json.data;
}

export interface ComprovantePayload {
  id?: string;
  nome: string;
  tipo: string;
  tamanho: number;
  base64: string;
}

export async function payFinancialEntryInDb(
  id: string, 
  paymentData: { 
    dataPagamento?: string; 
    valorPago?: number; 
    observacao?: string;
    comprovante?: ComprovantePayload;
    comprovantes?: ComprovantePayload[];
  }
): Promise<FinancialEntry> {
  const res = await apiFetch(`/financial/entries/${id}/pay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paymentData)
  });
  const json = await res.json();
  return json.data;
}

export async function downloadFinancialComprovanteBlob(id: string, index?: number): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const query = index !== undefined ? `?index=${index}` : '';
  const res = await apiFetch(`/financial/entries/${id}/comprovante${query}`);
  if (!res.ok) {
    const errorJson = await res.json().catch(() => null);
    throw new Error(errorJson?.error || 'Erro ao carregar comprovante.');
  }
  const contentDisp = res.headers.get('Content-Disposition') || '';
  let filename = 'comprovante';
  const match = contentDisp.match(/filename="?([^"]+)"?/);
  if (match && match[1]) {
    try {
      filename = decodeURIComponent(match[1]);
    } catch {
      filename = match[1];
    }
  }
  const mimeType = res.headers.get('Content-Type') || 'application/octet-stream';
  const blob = await res.blob();
  return { blob, filename, mimeType };
}

export async function batchPayFinancialEntriesInDb(
  ids: string[],
  paymentData: { dataPagamento?: string; observacao?: string } = {}
): Promise<{ count: number; data: FinancialEntry[]; message: string }> {
  const res = await apiFetch('/financial/entries/batch-pay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, ...paymentData })
  });
  const json = await res.json();
  return json;
}

export async function importFinancialSpreadsheetInDb(payload: {
  entries: any[];
  targetYear: string;
  targetMonth: string;
  mode: 'append' | 'replace_month';
}): Promise<{ count: number; totalValor: number; message: string }> {
  const res = await apiFetch('/financial/import-spreadsheet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const errorJson = await res.json().catch(() => null);
    throw new Error(errorJson?.error || 'Erro ao importar lote de lançamentos da planilha.');
  }
  const json = await res.json();
  return json.data;
}

export async function deleteFinancialEntryFromDb(id: string, password?: string): Promise<void> {
  await apiFetch(`/financial/entries/${id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
}

export async function cancelRecurringSeriesInDb(recorrenciaId: string): Promise<void> {
  await apiFetch(`/financial/recurring/${encodeURIComponent(recorrenciaId)}`, {
    method: 'DELETE'
  });
}

export async function fetchRecurringSeriesEntriesFromDb(recorrenciaId: string): Promise<FinancialEntry[]> {
  const res = await apiFetch(`/financial/recurring/${encodeURIComponent(recorrenciaId)}/entries`);
  const json = await res.json();
  return json.data || [];
}

export async function terminateRecurringSeriesInDb(recorrenciaId: string, cutoffDate?: string): Promise<{ deletedCount: number; success: boolean }> {
  const res = await apiFetch(`/financial/recurring/${encodeURIComponent(recorrenciaId)}/terminate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cutoffDate })
  });
  const json = await res.json();
  return json.data || { deletedCount: 0, success: true };
}

export async function syncFinancialOrdersInDb(): Promise<{ createdCount: number; message: string }> {
  const res = await apiFetch('/financial/sync-orders', {
    method: 'POST'
  });
  const json = await res.json();
  return json.data;
}

export async function importFinancialClientSheetInDb(customFilePath?: string): Promise<{ importedCount: number; totalValor: number; message: string }> {
  const res = await apiFetch('/financial/import-sheet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customFilePath })
  });
  const json = await res.json();
  return json.data;
}

export async function restoreDatabaseBackupApi(backupData: any): Promise<{
  success: boolean;
  restoredSuppliersCount: number;
  restoredProductsCount: number;
  restoredOrdersCount: number;
  restoredItemsCount: number;
  restoredConditionsCount: number;
}> {
  const res = await apiFetch('/config/restore-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(backupData)
  });
  return res.json();
}

export async function exportDatabaseBackupApi(): Promise<Record<string, string>> {
  const res = await apiFetch('/config/export-backup');
  return res.json();
}

export async function sendOrderToDistributionApi(orderId: string): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/send-to-distribution`, {
    method: 'POST'
  });
  return res.json();
}

export async function releaseOrderToSeparationApi(orderId: string, payload: any = {}): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/release-to-separation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function concludeSeparationApi(orderId: string, payload: any = {}): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/conclude-separation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function applyPhysicalDivergenceApi(orderId: string, payload: {
  itemId: string;
  novoPack: number;
  novasCaixas: number;
  novasUnidades?: number;
  novaGrade?: Record<string, number>;
  motivo: string;
  expectedVersion?: number;
}): Promise<{ success: boolean; message: string; order: PurchaseOrder; divergence: any }> {
  const res = await apiFetch(`/orders/${orderId}/physical-divergence`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function revertPhysicalDivergenceApi(orderId: string, divergenceId: string, payload: { expectedVersion?: number } = {}): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/physical-divergence/${divergenceId}/revert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function sendOrderToFaturamentoApi(orderId: string, payload: any = {}): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/send-to-faturamento`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function finalizeOrderPipelineApi(orderId: string): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/finalize`, {
    method: 'POST'
  });
  return res.json();
}

export async function rollbackOrderStatusApi(
  orderId: string, 
  payload: { targetStatus: OrderStatus; password?: string; reason?: string }
): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${orderId}/rollback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function rescheduleOrderDeliveryApi(
  orderId: string,
  payload: { novaDataEntregaPrevista: string; ajustarBoletos?: boolean; motivo?: string }
): Promise<{ success: boolean; message: string; order: PurchaseOrder }> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/reschedule-delivery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function fetchDistributionAuditLogs(orderId?: string, numeroPedido?: string): Promise<DistributionAuditLog[]> {
  let url = '/audit/distribution';
  if (orderId) {
    url += `/${encodeURIComponent(orderId)}`;
  }
  if (numeroPedido) {
    url += `${orderId ? '?' : '/?'}numeroPedido=${encodeURIComponent(numeroPedido)}`;
  }
  const res = await apiFetch(url);
  return res.json();
}

export async function fetchFinancialAuditLogs(params: { entryId?: string; orderId?: string } = {}): Promise<FinancialAuditLog[]> {
  const query = new URLSearchParams();
  if (params.entryId) query.append('entryId', params.entryId);
  if (params.orderId) query.append('orderId', params.orderId);
  const qs = query.toString();
  const url = qs ? `/audit/financial?${qs}` : '/audit/financial';
  const res = await apiFetch(url);
  return res.json();
}

// API ATÔMICA DE SEPARAÇÃO E DOCA
export async function fetchSeparationState(orderId: string): Promise<any> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/separation`);
  return res.json();
}

export async function updateSeparationCheckApi(
  orderId: string,
  storeId: string,
  itemId: string,
  payload: { conferido: boolean; expectedVersion?: number }
): Promise<{ success: boolean; check: any; version: number }> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/separation/checks/${encodeURIComponent(storeId)}/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function addSeparationDamageApi(
  orderId: string,
  payload: { itemId: string; storeId?: string; lojaId?: string; quantidade: number; tipo?: string; motivo?: string; observacao?: string; expectedVersion?: number }
): Promise<{ success: boolean; damage: AvariaRecord; version: number }> {
  const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/separation/damages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function deleteSeparationDamageApi(
  orderId: string,
  damageId: string,
  expectedVersion?: number
): Promise<{ success: boolean; version: number }> {
  const url = expectedVersion !== undefined
    ? `/orders/${encodeURIComponent(orderId)}/separation/damages/${encodeURIComponent(damageId)}?expectedVersion=${expectedVersion}`
    : `/orders/${encodeURIComponent(orderId)}/separation/damages/${encodeURIComponent(damageId)}`;
  const res = await apiFetch(url, {
    method: 'DELETE'
  });
  return res.json();
}
