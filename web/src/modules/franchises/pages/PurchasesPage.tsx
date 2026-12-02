import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '../../../shared/types';
import { apiFetch } from '../../../utils/api';

type Product = { id: string; code: string; name: string; category: string; unit: string; priceCents: number; active: number };
type Order = { id: string; storeName: string; status: string; createdAt: string; totalCents: number; items: Array<Product & { quantity: number; lineTotal: number }> };
const money = (cents: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white';
const button = 'rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const labels: Record<string, string> = { requested: 'Solicitado', approved: 'Aprovado', fulfilled: 'Separado', received: 'Recebido', rejected: 'Recusado' };

export function PurchasesPage({ currentUser }: { currentUser: User }) {
  const manager = currentUser.id === 'usr_root' ||
    (currentUser.role !== 'unidade' && ['diretoria', 'comprador'].includes(currentUser.role) && currentUser.permissions?.['franchise:purchases:manage'] !== false);
  const canBuy = Boolean(currentUser.storeId && currentUser.permissions?.['nav:franchise_purchases'] !== false);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('unidade');
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      const [catalog, requests] = await Promise.all([
        apiFetch('/franchise-purchases/products').then(response => response.json() as Promise<Product[]>),
        apiFetch('/franchise-purchases/orders').then(response => response.json() as Promise<Order[]>),
      ]);
      setProducts(catalog); setOrders(requests);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as compras.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const shown = useMemo(() => products.filter(product =>
    (manager || product.active) && `${product.code} ${product.name} ${product.category}`.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))),
  [products, manager, search]);
  const cartLines = products.filter(product => product.active && cart[product.id] > 0);
  const total = cartLines.reduce((sum, product) => sum + cart[product.id] * product.priceCents, 0);

  const post = async (url: string, data: unknown) => {
    setPending(true); setError(''); setNotice('');
    try {
      await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      await reload();
      setNotice('Operação salva.');
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a operação.');
      return false;
    } finally { setPending(false); }
  };
  const createProduct = async (event: React.FormEvent) => {
    event.preventDefault();
    const priceCents = Math.round(Number(price.replace(',', '.')) * 100);
    if (await post('/franchise-purchases/products', { code, name, category, unit, priceCents })) {
      setCode(''); setName(''); setCategory(''); setPrice('');
    }
  };
  const placeOrder = async () => {
    if (await post('/franchise-purchases/orders', { items: cartLines.map(product => ({ id: product.id, quantity: cart[product.id] })) })) setCart({});
  };

  return <section className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" aria-labelledby="purchases-title">
    <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950 p-6 text-white"><h1 id="purchases-title" className="text-2xl font-bold">Compras de Insumos · Mega 12</h1><p className="mt-2 text-sm text-slate-200">Catálogo, pedidos por unidade e atendimento pela matriz.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {manager && <form onSubmit={createProduct} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2 lg:grid-cols-3">
      <h2 className="font-bold dark:text-white sm:col-span-2 lg:col-span-3">Cadastrar material</h2>
      <label className="text-sm dark:text-white">Código<input required maxLength={60} className={input} value={code} onChange={event => setCode(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Nome<input required maxLength={160} className={input} value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Categoria<input required maxLength={100} className={input} value={category} onChange={event => setCategory(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Unidade de medida<input required maxLength={30} className={input} value={unit} onChange={event => setUnit(event.target.value)} /></label>
      <label className="text-sm dark:text-white">Preço unitário (R$)<input required type="number" min="0" step="0.01" className={input} value={price} onChange={event => setPrice(event.target.value)} /></label>
      <button disabled={pending} className={`${button} self-end`}>Cadastrar</button>
    </form>}
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h2 className="font-bold dark:text-white">Produtos</h2><label className="block text-sm dark:text-white">Buscar por nome, código ou categoria<input className={input} value={search} onChange={event => setSearch(event.target.value)} /></label>
      {loading ? <p className="text-sm text-slate-500">Carregando...</p> : shown.length ? <div className="grid gap-3 md:grid-cols-2">{shown.map(product => <article key={product.id} className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
        <h3 className="font-semibold dark:text-white">{product.name} · {product.code}</h3><p className="text-xs text-slate-500">{product.category} · {product.unit} · {money(product.priceCents)} {product.active ? '' : '· Indisponível'}</p>
        {canBuy && Boolean(product.active) && <label className="mt-3 block text-sm dark:text-white">Quantidade<input type="number" min="0" max="1000" step="1" className={`${input} max-w-36`} value={cart[product.id] || ''} onChange={event => setCart(previous => ({ ...previous, [product.id]: Math.max(0, Math.min(1000, Math.floor(Number(event.target.value) || 0))) }))} /></label>}
        {manager && <button type="button" disabled={pending} className="mt-3 text-sm font-semibold text-emerald-700" onClick={() => void post(`/franchise-purchases/products/${product.id}/availability`, { active: !product.active })}>{product.active ? 'Desativar' : 'Ativar'}</button>}
      </article>)}</div> : <p className="text-sm text-slate-500">Nenhum produto cadastrado.</p>}
    </div>
    {canBuy && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5"><h2 className="font-bold text-emerald-900">Carrinho · {cartLines.length} itens · {money(total)}</h2>
      <p className="mt-1 text-xs text-emerald-800">O pedido será atribuído automaticamente à sua unidade. Confirme as quantidades antes de enviar.</p>
      <button type="button" disabled={pending || !cartLines.length} className={`mt-3 ${button}`} onClick={() => void placeOrder()}>Enviar pedido</button></div>}
    <div className="space-y-3"><h2 className="text-lg font-bold dark:text-white">{manager ? 'Gerenciar pedidos' : 'Meus pedidos'}</h2>
      {!loading && !orders.length && <p className="rounded-xl border border-slate-200 p-6 text-sm text-slate-500">Nenhum pedido ainda.</p>}
      {orders.map(order => <article key={order.id} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold dark:text-white">{order.storeName} · {new Date(order.createdAt).toLocaleString('pt-BR')}</h3><span className="text-sm font-semibold text-emerald-700">{labels[order.status] || order.status}</span></div>
        <ul className="mt-2 text-sm text-slate-600 dark:text-slate-300">{order.items.map(item => <li key={item.id}>{item.quantity} × {item.name} · {money(item.lineTotal)}</li>)}</ul>
        <p className="mt-2 text-sm font-bold dark:text-white">Total: {money(order.totalCents)}</p>
        <div className="mt-3 flex flex-wrap gap-2">{manager && order.status === 'requested' && <><button type="button" disabled={pending} className={button} onClick={() => void post(`/franchise-purchases/orders/${order.id}/status`, { status: 'approved' })}>Aprovar</button><button type="button" disabled={pending} className="rounded-lg border border-rose-300 px-4 py-2 text-sm text-rose-800" onClick={() => void post(`/franchise-purchases/orders/${order.id}/status`, { status: 'rejected' })}>Recusar</button></>}
          {manager && order.status === 'approved' && <button type="button" disabled={pending} className={button} onClick={() => void post(`/franchise-purchases/orders/${order.id}/status`, { status: 'fulfilled' })}>Marcar separado</button>}
          {canBuy && order.status === 'fulfilled' && <button type="button" disabled={pending} className={button} onClick={() => void post(`/franchise-purchases/orders/${order.id}/status`, { status: 'received' })}>Confirmar recebimento</button>}
        </div>
      </article>)}
    </div>
  </section>;
}
