import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { trackItems } from '../services/analytics';
import { readCatalog } from '../services/catalog';
import { useShop } from '../stores/shop';
import type { Product } from '../types/shop';
import { cartLines, normalize } from '../utils/shop';
import { Catalog, type Filters } from './Catalog';
import { Header } from './Header';
import { Hero } from './Hero';
import { Panel } from './Panel';

const TOAST_DURATION_MS = 3200;
const initial: Filters = { category: 0, order: 'default', favOnly: false, query: '' };

export function Storefront() {
  const [filters, setFilters] = useState(initial);
  const [panel, setPanel] = useState<{ id: string } | 'cart' | null>(null);
  const [toast, setToast] = useState<{ message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { cart, catalog, status, restore, change, setCatalog, failCatalog } = useShop();
  const selection = panel === 'cart' ? panel : catalog.products.find(p => p.id === panel?.id);
  const count = cartLines(cart, catalog.products, catalog.packages).reduce((sum, line) => sum + line.quantity, 0);
  const query = normalize(filters.query);

  useEffect(restore, [restore]);
  useEffect(() => {
    let active = true;
    readCatalog().then(
      data => { if (active) setCatalog(data); },
      () => { if (active) failCatalog(); }
    );
    return () => { active = false; };
  }, [attempt, setCatalog, failCatalog]);
  useEffect(() => {
    if (status !== 'ready') setPanel(null);
  }, [status]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function open(item: Product | 'cart') {
    if (status !== 'ready') return;
    setToast(null);
    setPanel(item === 'cart' ? item : { id: item.id });
    if (item !== 'cart') trackItems('view_item', [{ product: item, quantity: 1 }]);
  }

  function add(product: Product, quantity = 1) {
    const next = (cart[product.id] ?? 0) + quantity;
    setPanel(null);
    change(product.id, next);
    if (next > 99) {
      setToast({ message: 'Máximo de 99 unidades' });
      return;
    }
    setToast({ message: quantity === 1 ? 'Producto agregado' : quantity + ' unidades agregadas' });
    trackItems('add_to_cart', [{ product, quantity }]);
  }

  function reset(favOnly = false) {
    setFilters({ ...initial, favOnly });
    window.scrollTo({ top: 0 });
  }

  return <>
    <Header query={filters.query} favOnly={filters.favOnly} count={count} showCart={() => open('cart')}
      toggleFavorites={() => reset(!filters.favOnly)} search={term => {
        setFilters({ ...initial, query: term, order: filters.order });
        window.scrollTo({ top: 0 });
      }} />
    <main id="main" tabIndex={-1} className="wrap" aria-busy={status === 'loading'}>
      {status === 'loading'
        ? <section className="catalog-error" role="status" data-catalog-loading>Cargando catálogo…</section>
        : status !== 'ready'
        ? <section className="catalog-error" role={status === 'error' ? 'alert' : 'status'}
            data-catalog-error={status === 'error' || undefined} data-catalog-empty={status === 'empty' || undefined}>
            <h2>{status === 'empty' ? 'Aún no hay productos publicados' : 'No pudimos cargar el catálogo'}</h2>
            <p>{status === 'empty' ? 'Vuelve pronto para ver las novedades.' : 'Revisa tu conexión e inténtalo de nuevo.'}</p>
            <button className="pill" type="button" data-retry onClick={() => {
              useShop.setState({ status: 'loading' });
              setAttempt(n => n + 1);
            }}>Reintentar</button>
          </section>
        : <>
            <Hero hidden={!!query || filters.favOnly} onView={open} />
            <a className="empBanner" href="/emprendedores/">
              <span className="empBannerTag">Emprende con NexbyteShop</span>
              <span><strong>{catalog.packages.some(p => p.active && p.cta === 'contenido') ? 'Tu negocio comienza desde $25' : 'Cotiza tu paquete emprendedor'}</strong> · Revende accesorios tecnológicos con poca inversión</span>
              <span className="empBannerCta">Explorar paquetes</span>
            </a>
            <Catalog filters={filters} setFilters={setFilters}
              reset={() => reset()} onView={open} onAdd={add} />
          </>}
    </main>
    {status === 'ready' && selection && <Panel selection={selection} count={count} onAdd={add} onClose={() => setPanel(null)}
      browse={() => {
        setPanel(null);
        reset();
        requestAnimationFrame(() => document.getElementById('catalog')?.scrollIntoView());
      }} />}
    <div id="toast" role="status" hidden={!toast}>
      {toast && <><Check /><span>{toast.message}</span><button id="goCart" onClick={() => open('cart')}>Ver carrito</button></>}
    </div>
  </>;
}
