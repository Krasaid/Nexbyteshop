import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Minus, Plus, ShoppingCart, X } from 'lucide-react';
import { MAX_RESALE_PRICE, type PublicPackage } from '../data/paquetes';
import { packageCartId } from '../data/schema';
import { QuotePaused, readCatalog } from '../services/catalog';
import { trackItems } from '../services/analytics';
import { useShop } from '../stores/shop';
import type { Product } from '../types/shop';
import { cartLines, chat, MAX_QUOTE_LENGTH, money, packageProduct } from '../utils/shop';
import {
  customQuoteMessage,
  packageQuoteMessage,
  projectPackage,
  type Projection
} from '../utils/paquetes';
import { ProductImage } from './ProductImage';
import { WhatsApp } from './WhatsApp';

type ProjectionResult = { projection: Projection | null; error: string | null };

const HERO_CONTACT = '¡Hola, NexbyteShop! Me gustaría consultar sobre los paquetes para emprendedores.';

function parseCentsInput(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const cents = Math.round(Number(trimmed) * 100);
  return Number.isSafeInteger(cents) && cents <= MAX_RESALE_PRICE ? cents : null;
}

function centsInput(cents: number) {
  return (cents / 100).toFixed(2);
}

function parseProjectionInputs(
  entries: ReadonlyArray<{ productId: string; suggested: number; raw: string | undefined }>,
  rawExpenses: string,
  build: (overrides: Record<string, number>, expenses: number) => Projection
): ProjectionResult {
  const overrides: Record<string, number> = {};
  let error: string | null = null;
  for (const { productId, suggested, raw } of entries) {
    const cents = raw === undefined ? suggested : parseCentsInput(raw);
    if (cents === null) {
      overrides[productId] = suggested;
      error ??= 'Ingresa precios de reventa válidos (hasta 2 decimales).';
    } else overrides[productId] = cents;
  }
  const expenseCents = rawExpenses.trim() === '' ? 0 : parseCentsInput(rawExpenses);
  if (expenseCents === null) error ??= 'Ingresa gastos adicionales válidos (hasta 2 decimales).';
  try {
    return { projection: build(overrides, expenseCents ?? 0), error };
  } catch (caught) {
    return {
      projection: null,
      error: caught instanceof Error ? caught.message : 'No se pudo calcular el paquete.'
    };
  }
}

function Calculator({ projection, expenses, setExpenses }: {
  projection: Projection;
  expenses: string;
  setExpenses: (value: string) => void;
}) {
  const expenseId = useId();
  return <div className="empCalc" aria-live="polite">
    <h3>Calculadora de ganancias</h3>
    <dl>
      <div><dt>Inversión</dt><dd>{money(projection.investment)}</dd></div>
      <div><dt>Ingresos proyectados</dt><dd>{money(projection.revenue)}</dd></div>
      <div><dt>Ganancia bruta estimada</dt><dd>{money(projection.grossProfit)}</dd></div>
      <div><dt>Rentabilidad sobre inversión</dt><dd>{projection.roiPercent} %</dd></div>
      <div>
        <dt><label htmlFor={expenseId}>Gastos adicionales opcionales (USD)</label></dt>
        <dd><input id={expenseId} type="text" inputMode="decimal" maxLength={10}
          placeholder="0.00" value={expenses} onChange={e => setExpenses(e.target.value)} /></dd>
      </div>
      <div className="empNet"><dt>Ganancia neta estimada</dt><dd>{money(projection.netProfit)}</dd></div>
    </dl>
    <p className="empDisclaimer">Valores ilustrativos configurables según tus costos y precios sugeridos; no garantizamos ganancias. Precio final y descuento por paquete se confirman con la tienda.</p>
  </div>;
}

function PackageDialog({ pkg, onClose, onRefresh }: { pkg: PublicPackage; onClose: () => void; onRefresh: (pkg: PublicPackage) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const products = useShop(state => state.catalog.products);
  const [resale, setResale] = useState<Record<string, string>>(() =>
    Object.fromEntries(pkg.items.map(item => [item.productId, centsInput(item.suggestedResalePrice)])));
  const [expenses, setExpenses] = useState('0.00');
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);
  const [warning, setWarning] = useState('');
  const published = useShop(state => state.catalog.packages.some(p => p.id === pkg.id && p.active && p.cta === 'contenido' && p.items.length > 0));

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const byId = useMemo(() => new Map(products.map(product => [product.id, product])), [products]);
  const result = useMemo(() => parseProjectionInputs(
    pkg.items.map(item => ({
      productId: item.productId,
      suggested: item.suggestedResalePrice,
      raw: resale[item.productId]
    })),
    expenses,
    (overrides, cents) => projectPackage(pkg, byId, overrides, cents)
  ), [pkg, byId, resale, expenses]);

  async function quote() {
    if (checking || !result.projection || result.error) return;
    setChecking(true);
    setNotice('');
    setWarning('');
    try {
      const latest = await readCatalog(true);
      if (!ref.current?.open) return;
      const current = latest.packages.find(p => p.id === pkg.id && p.active && p.cta === 'contenido');
      useShop.getState().setCatalog(latest);
      if (!current || !current.items.length) return;
      const namesChanged = current.items.some(item =>
        latest.products.find(p => p.id === item.productId)?.name !== byId.get(item.productId)?.name);
      const changed = current.price !== pkg.price || current.name !== pkg.name || namesChanged
        || JSON.stringify(current.items) !== JSON.stringify(pkg.items);
      if (changed) {
        onRefresh(current);
        setResale(Object.fromEntries(current.items.map(i => [i.productId, centsInput(i.suggestedResalePrice)])));
        setWarning('Cambió el paquete. Revisa el precio, los productos y la reventa antes de cotizar de nuevo.');
        return;
      }
      if (current.items.some(i => !latest.products.some(p => p.id === i.productId && p.available))) {
        setWarning('Paquete agotado. Vuelve a consultar más tarde.');
        return;
      }
      window.location.assign(chat(packageQuoteMessage(current, result.projection)));
    } catch (error) {
      setWarning(error instanceof QuotePaused
        ? 'Cotizaciones en pausa mientras actualizamos el catálogo.'
        : 'No pudimos verificar el paquete. Revisa tu conexión y vuelve a intentarlo.');
    } finally {
      setChecking(false);
    }
  }

  function addToCart() {
    if (!result.projection || result.error) return;
    const state = useShop.getState();
    const id = packageCartId(pkg.id);
    const quantity = (state.cart[id] ?? 0) + 1;
    if (quantity > 99) {
      setNotice('El carrito admite máximo 99 paquetes.');
      return;
    }
    const hypothetical = { ...state.cart, [id]: quantity };
    const available = cartLines(hypothetical, products, state.catalog.packages)
      .find(line => line.product.id === id)?.product.available;
    if (!available) {
      setNotice('Alguno de los productos del paquete está agotado. Consulta por WhatsApp.');
      return;
    }
    state.change(id, quantity);
    trackItems('add_to_cart', [{ product: packageProduct(pkg), quantity: 1, package: pkg }]);
    setNotice('Paquete agregado al carrito con su precio comercial (' + money(pkg.price) + ').');
  }

  const missing = !published || !pkg.items.length || pkg.items.some(item => !byId.has(item.productId));

  return <dialog ref={ref} id="empDialog" aria-labelledby="empDialogTitle" className="empDetails"
    onCancel={onClose} onClick={e => {
      if (e.target !== e.currentTarget) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
    }}>
    <button className="x" aria-label="Cerrar" onClick={onClose}><X /></button>
    {missing
      ? <div className="empDialogBody"><h2 id="empDialogTitle">Paquete no disponible</h2>
          <p>Este paquete ya no está disponible. Consulta las demás opciones.</p></div>
      : <div className="empDialogBody">
        <small>Paquete {pkg.tagline}</small>
        <h2 id="empDialogTitle">Paquete {pkg.name} — {money(pkg.price)}</h2>
        <p>{pkg.description}</p>
        <p className="empDisclaimer">Ejemplo ilustrativo de contenido y reventa. Edita los precios a los que planeas revender cada producto.</p>
        <div className="empTableWrap">
          <table className="empTable">
            <thead><tr><th>Producto</th><th>Cantidad</th><th>Reventa unitaria (USD)</th><th>Subtotal</th></tr></thead>
            <tbody>
              {result.projection && result.projection.lines.map(line => <tr key={line.product.id}>
                <th scope="row">{line.product.name}</th>
                <td>{line.quantity}</td>
                <td><input disabled={checking} aria-label={'Reventa unitaria de ' + line.product.name} type="text" inputMode="decimal"
                  maxLength={10} value={resale[line.product.id] ?? ''}
                  onChange={e => setResale(current => ({ ...current, [line.product.id]: e.target.value }))} /></td>
                <td>{money(line.subtotal)}</td>
              </tr>)}
            </tbody>
            {result.projection && <tfoot><tr>
              <th scope="row">Total</th><td>{result.projection.units}</td><td></td>
              <td>{money(result.projection.revenue)}</td>
            </tr></tfoot>}
          </table>
        </div>
        {result.error && <p role="alert" className="quoteNotice">{result.error}</p>}
        {result.projection && <Calculator projection={result.projection} expenses={expenses} setExpenses={setExpenses} />}
        {warning && <p role="alert" className="quoteNotice">{warning}</p>}
        {notice && <p role="status" className="empNotice"><Check />{notice}{notice.includes('carrito') && <a href="/">Ver carrito</a>}</p>}
        <div className="empActions">
          <button type="button" className="pill" disabled={checking || !result.projection || !!result.error} onClick={addToCart}>
            <ShoppingCart />Agregar al carrito
          </button>
          {result.projection && !result.error && <button type="button" className="pill empWhatsapp"
            disabled={checking} onClick={() => void quote()}><WhatsApp />{checking ? 'Verificando…' : 'Cotizar por WhatsApp'}</button>}
        </div>
      </div>}
  </dialog>;
}

function PackageQuote() {
  const products = useShop(state => state.catalog.products);
  const [selection, setSelection] = useState<Record<string, number>>({});
  const lines = cartLines(selection, products);
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  const message = customQuoteMessage(lines);
  const tooLong = message.length > MAX_QUOTE_LENGTH;

  function changeQuantity(id: string, delta: number) {
    setSelection(current => {
      const next = { ...current };
      const quantity = (current[id] ?? 0) + delta;
      if (quantity > 0) next[id] = Math.min(quantity, 99);
      else delete next[id];
      return next;
    });
  }

  return <section id="arma-tu-paquete" className="empBuilder" aria-labelledby="empBuilderTitle">
    <h2 id="empBuilderTitle">Cotiza tu paquete emprendedor</h2>
    <p>Elige los productos y las cantidades. Te confirmamos el precio del paquete, la disponibilidad y la entrega por WhatsApp.</p>
    <div className="empPicker">
      {products.map(product => {
        const quantity = selection[product.id] ?? 0;
        return <div className="empPick" key={product.id} data-selected={quantity > 0}>
          <div className="thumb"><ProductImage alt="" loading="lazy" product={product} /></div>
          <div className="empPickInfo">
            <h3>{product.name}</h3>
            {!product.available && <small>Agotado</small>}
          </div>
          <div className="stepper">
            <button aria-label={'Restar ' + product.name} data-custom-step="-1" disabled={!quantity}
              onClick={() => changeQuantity(product.id, -1)}><Minus /></button>
            <span>{quantity}</span>
            <button aria-label={'Sumar ' + product.name} data-custom-step="1" disabled={!product.available || quantity >= 99}
              onClick={() => changeQuantity(product.id, 1)}><Plus /></button>
          </div>
        </div>;
      })}
    </div>
    <div className="empSummary">
      <div className="sectionHead">
        <h3 aria-live="polite">Tu selección · {units} {units === 1 ? 'unidad' : 'unidades'}</h3>
        {units > 0 && <button type="button" onClick={() => setSelection({})}>Limpiar selección</button>}
      </div>
      {units > 0 && <ul>{lines.map(({ product, quantity }) =>
        <li key={product.id}>{quantity} × {product.name}</li>)}</ul>}
      {tooLong && <p role="alert" className="quoteNotice">La lista es muy larga para WhatsApp. Divide la solicitud en dos mensajes.</p>}
      {units > 0 && !tooLong
        ? <a className="pill empWhatsapp" target="_blank" rel="noopener noreferrer" href={chat(message)}>
            <WhatsApp />Cotizar por WhatsApp
          </a>
        : <button className="pill empWhatsapp" disabled><WhatsApp />Cotizar por WhatsApp</button>}
    </div>
  </section>;
}

export function Entrepreneurs() {
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState<PublicPackage | null>(null);
  const { catalog, status, restore, setCatalog, failCatalog } = useShop();
  const count = cartLines(useShop(state => state.cart), catalog.products, catalog.packages)
    .reduce((sum, line) => sum + line.quantity, 0);
  const visible = catalog.packages.filter(pkg => pkg.active);
  const hasFixed = visible.some(pkg => pkg.cta === 'contenido');
  const preferredHero = ['braid', 'air', 'dual', 'stand']
    .map(id => catalog.products.find(product => product.id === id))
    .filter((product): product is Product => !!product);
  const heroProducts = preferredHero.length ? preferredHero : catalog.products.slice(0, 4);

  useEffect(restore, [restore]);
  useEffect(() => {
    let alive = true;
    readCatalog().then(
      data => { if (alive) setCatalog(data); },
      () => { if (alive) failCatalog(); }
    );
    return () => { alive = false; };
  }, [attempt, setCatalog, failCatalog]);
  useEffect(() => {
    if (status !== 'ready') setActive(null);
  }, [status]);

  return <>
    <header className="sticky top-0 z-5 bg-white [border-bottom:1px_solid_#eee]">
      <div className="wrap top">
        <a className="brand" href="/"><img src="/logo.svg" alt="" width="39" height="39" />NexbyteShop</a>
        <nav className="links" aria-label="Navegación principal">
          <a href="/">Inicio</a>
          <a href="/#catalog">Productos</a>
          <a href="/emprendedores/" aria-current="page">Emprendedores</a>
          <a className="contact" aria-label="Contacto por WhatsApp" data-contact href={chat(HERO_CONTACT)}
            target="_blank" rel="noopener noreferrer"><WhatsApp /><span>Contacto</span></a>
          <a className="cart pill" href="/" aria-label={`Mi carrito, ${count} artículos`}>
            <ShoppingCart /><span>Carrito</span><b>{count}</b>
          </a>
        </nav>
      </div>
      <nav className="wrap empSubnav" aria-label="Secciones de la tienda">
        <a href="/">Inicio</a>
        <a href="/#catalog">Productos</a>
        <a href="/emprendedores/" aria-current="page">Emprendedores</a>
      </nav>
    </header>
    <main id="main" tabIndex={-1} className="wrap" aria-busy={status === 'loading'}>
      <section className="empHero" aria-labelledby="empHeroTitle">
        <div className="copy">
          <div className="eyebrow">Emprende con NexbyteShop</div>
          <h1 id="empHeroTitle">{hasFixed ? 'Tu negocio comienza desde $25' : 'Cotiza tu paquete para emprender'}</h1>
          <p>Emprende revendiendo accesorios tecnológicos. Elige el paquete que mejor se adapte a tu presupuesto y comienza a generar ingresos.</p>
          <div className="offer">
            <a className="pill" href={visible.length ? '#paquetes' : '#arma-tu-paquete'}>
              {visible.length ? 'Explorar paquetes' : 'Elegir productos'}
            </a>
            <a className="pill empWhatsapp" target="_blank" rel="noopener noreferrer" href={chat(HERO_CONTACT)}>
              <WhatsApp />Consultar por WhatsApp
            </a>
          </div>
        </div>
        <div className="empBox" aria-hidden="true">
          {heroProducts.map(product => <div className="empBoxItem" key={product.id}>
            <ProductImage alt="" product={product} />
          </div>)}
        </div>
      </section>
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
          {visible.length > 0 && <section id="paquetes" aria-labelledby="empPackagesTitle">
            <div className="sectionHead"><h2 id="empPackagesTitle">Paquetes disponibles</h2></div>
            <div className="empGrid">
              {visible.map(pkg => <article className="empCard" key={pkg.id}>
                {pkg.recommended && <span className="badge">Recomendado</span>}
                {pkg.img && <div className="empCardImg"><ProductImage alt="" loading="lazy" product={packageProduct(pkg)} /></div>}
                <small>{pkg.tagline}</small>
                <h3>{pkg.name}</h3>
                <strong>{pkg.cta === 'cotizar' ? 'A cotizar' : money(pkg.price)}</strong>
                <p>{pkg.description}</p>
                {pkg.cta === 'contenido'
                  ? <button type="button" className="pill" data-package={pkg.id} onClick={() => setActive(pkg)}>Ver contenido</button>
                  : <a className="pill" data-package={pkg.id} href="#arma-tu-paquete">Elegir productos</a>}
              </article>)}
            </div>
          </section>}
          <PackageQuote />
        </>}
    </main>
    {status === 'ready' && active && <PackageDialog key={active.id} pkg={active} onRefresh={setActive} onClose={() => setActive(null)} />}
    <a className="float" target="_blank" rel="noopener noreferrer" data-contact href={chat(HERO_CONTACT)}
      aria-label="Contactar por WhatsApp" title="Contactar por WhatsApp"><WhatsApp /></a>
  </>;
}
