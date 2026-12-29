import { ProductImage } from './ProductImage';
import { useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import { QuotePaused, readCatalog } from '../services/catalog';
import { trackItems } from '../services/analytics';
import { useShop } from '../stores/shop';
import type { AddProduct, Product } from '../types/shop';
import { cartLines, categoryName, chat, money, MAX_QUOTE_LENGTH, quoteMessage, total } from '../utils/shop';
import { WhatsApp } from './WhatsApp';

interface PanelProps {
  selection: Product | 'cart';
  onAdd: AddProduct;
  count: number;
  onClose: () => void;
  browse: () => void;
}

function Stepper({ id = '', quantity, change }: { id?: string; quantity: number; change: (n: number) => void }) {
  return <div className="stepper">
    <button aria-label="Restar una unidad" data-step="-1" data-id={id} disabled={quantity <= 1}
      onClick={() => change(quantity - 1)}><Minus /></button>
    <span>{quantity}</span>
    <button aria-label="Sumar una unidad" data-step="1" data-id={id} disabled={quantity >= 99}
      onClick={() => change(quantity + 1)}><Plus /></button>
  </div>;
}

function Details({ product, onAdd }: { product: Product; onAdd: AddProduct }) {
  const categories = useShop(state => state.catalog.categories);
  const [quantity, setQuantity] = useState(1);
  const question = '¡Hola, NexbyteShop! Quisiera consultar precio y disponibilidad de este producto: ' + product.name + '.';
  return <>
    <div className="detailPhoto"><ProductImage product={product} alt={product.name} /></div>
    <div className="info">
      <small>{categoryName(categories, product.category)}</small>
      <h2 id="panelTitle">{product.name}</h2>
      <strong>{money(product.price)}</strong>
      <p>{product.desc}</p>
      <div className="detailActions">
        {product.available && <Stepper quantity={quantity} change={setQuantity} />}
        <button disabled={!product.available} className="pill" data-add={product.id} onClick={() => onAdd(product, quantity)}><ShoppingCart />{product.available ? 'Agregar al carrito' : 'Agotado'}</button>
      </div>
      <a className="ask" target="_blank" rel="noopener noreferrer" href={chat(question)}><WhatsApp /> Consultar por WhatsApp</a>
    </div>
  </>;
}

function CartDrawer({ count, onClose, browse }: Pick<PanelProps, 'count' | 'onClose' | 'browse'>) {
  const cart = useShop(state => state.cart);
  const change = useShop(state => state.change);
  const catalog = useShop(state => state.catalog);
  const lines = cartLines(cart, catalog.products, catalog.packages);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');
  const [copyText, setCopyText] = useState('');
  const drawer = useRef<HTMLDivElement>(null);

  async function quote(copy = false) {
    if (checking || !lines.length) return;
    setChecking(true);
    setNotice('');
    setCopyText('');
    try {
      const latest = await readCatalog(true);
      const state = useShop.getState();
      if (!drawer.current || state.cart !== cart || state.catalog !== catalog || state.status !== 'ready') return;
      const updated = cartLines(cart, latest.products, latest.packages);
      const changed = lines.some(({ product, package: pkg }) => {
        if (pkg) {
          const current = latest.packages.find(item => item.id === pkg.id);
          return !current || !current.active || !current.items.length || current.price !== pkg.price
            || current.name !== pkg.name || JSON.stringify(current.items) !== JSON.stringify(pkg.items);
        }
        const current = latest.products.find(item => item.id === product.id);
        return !current || !current.available || current.price !== product.price || current.name !== product.name;
      });
      state.setCatalog(latest);
      if (changed || updated.some(line => !line.product.available)) {
        setNotice('Cambió el precio, la composición o la disponibilidad. Revisa el carrito antes de volver a cotizar.');
        return;
      }
      const message = quoteMessage(updated);
      if (message.length > MAX_QUOTE_LENGTH) {
        setCopyText(message);
        if (copy) {
          try {
            await navigator.clipboard.writeText(message);
            setNotice('Cotización copiada.');
          } catch {
            setNotice('Selecciona el texto y cópialo manualmente.');
          }
        }
        return;
      }
      trackItems('begin_checkout', updated);
      window.location.assign(chat(message));
    } catch (error) {
      if (error instanceof QuotePaused) {
        setNotice('Cotizaciones en pausa mientras actualizamos el catálogo. Vuelve a intentarlo en unos minutos.');
        return;
      }
      setNotice('No pudimos verificar precios y disponibilidad. Revisa tu conexión y vuelve a cotizar.');
    } finally {
      setChecking(false);
    }
  }
  return <>
    <div ref={drawer} className="drawerHeader"><h2 id="panelTitle">Mi carrito</h2><b>{count}</b></div>
    {notice && <p role="alert" className="quoteNotice">{notice}</p>}
    {copyText && copyText === quoteMessage(lines) && <div className="quoteNotice" role="status">
      El pedido es demasiado largo para el enlace. Copia el detalle completo y revísalo en WhatsApp.
      <textarea readOnly rows={4} style={{ width: '100%' }} aria-label="Cotización completa"
        value={copyText} onFocus={event => event.currentTarget.select()} />
      <button type="button" disabled={checking} onClick={() => void quote(true)}>Copiar cotización completa</button>
    </div>}
    {lines.length ? <>
      <div className="lines">
        {lines.map(({ product, quantity, package: pkg }) => {
          const summary = pkg
            ? pkg.items
                .map(item => `${item.quantity} × ${catalog.products.find(p => p.id === item.productId)?.name ?? '#' + item.productId}`)
                .join(' · ')
            : '';
          return <div className="line" key={product.id} data-package-line={pkg?.id}>
            <div className="thumb"><ProductImage alt="" product={product} /></div>
            <div>
              <h3>{product.name}</h3>
              <small>
                {product.available
                  ? money(product.price) + ' c/u'
                  : pkg ? 'Agotado · Elimina este paquete' : 'Agotado · Elimina este producto'}
              </small>
              {summary && <p className="pkgSummary">{summary}</p>}
              {product.available && <Stepper id={product.id} quantity={quantity} change={n => change(product.id, n)} />}
            </div>
            <div className="lineEnd">
              <button data-remove={product.id} aria-label={'Eliminar ' + product.name} onClick={() => {
                trackItems('remove_from_cart', [{ product, quantity, ...(pkg ? { package: pkg } : {}) }]);
                change(product.id, 0);
              }}><Trash2 /></button>
              <strong>{money(product.price * quantity)}</strong>
            </div>
          </div>;
        })}
      </div>
      <div className="checkout">
        <div aria-live="polite"><span>Total estimado</span><strong>{money(total(lines))}</strong></div>
        <p>Confirma precios, disponibilidad y entrega con la tienda. Podrás revisar el mensaje antes de enviarlo.</p>
        <button className="pill" data-quote disabled={checking || lines.some(line => !line.product.available)} onClick={() => void quote()}>
          <WhatsApp />{checking ? 'Verificando…' : 'Cotizar por WhatsApp'}
        </button>
        <button data-close onClick={onClose}>Seguir comprando</button>
      </div>
    </> : <div className="empty">
      <ShoppingCart /><h3>Tu carrito está vacío</h3><p>Agrega productos para pedir una cotización.</p>
      <button className="pill" data-browse onClick={browse}>Explorar productos</button>
    </div>}
  </>;
}

export function Panel(props: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const { selection, onClose, onAdd } = props;
  return <dialog ref={ref} id="panel" aria-labelledby="panelTitle" className={selection === 'cart' ? 'drawer' : 'details'}
    onCancel={onClose} onClick={e => {
      if (e.target !== e.currentTarget) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
    }}>
    <button className="x" aria-label="Cerrar" data-close onClick={onClose}><X /></button>
    {selection === 'cart' ? <CartDrawer {...props} /> : <Details product={selection} onAdd={onAdd} />}
  </dialog>;
}
