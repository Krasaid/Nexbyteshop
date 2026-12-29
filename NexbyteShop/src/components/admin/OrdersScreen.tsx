import { useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { MessageCircle, Plus, Search, Trash2, X } from 'lucide-react';
import { ORDER_CHANNELS, ORDER_STATUSES, PACKAGE_CART_PREFIX, packageCartId } from '../../data/schema';
import { computeOrderTotal, orderItemFromPackage, orderWhatsAppSummary } from '../../services/cms-logic';
import { transitions } from '../../services/inventory';
import type { AdminBackend } from './backend';
import type {
  CmsPackage,
  CmsProduct,
  Order,
  OrderChannel,
  OrderItem,
  OrderStatus
} from '../../types/shop';
import { money, normalize } from '../../utils/shop';

const RETRY_KEY = 'nexbyte.pending-order';

function rememberOperation(id?: string) {
  try {
    if (id) sessionStorage.setItem(RETRY_KEY, id);
    else sessionStorage.removeItem(RETRY_KEY);
  } catch {
    // El formulario mantiene la clave en memoria si el almacenamiento está bloqueado.
  }
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  enviado: 'Enviado',
  entregado: 'Entregado',
  devuelto: 'Devuelto',
  cancelado: 'Cancelado'
};

const STATUS_STYLES: Record<OrderStatus, string> = {
  pendiente: 'bg-amber-100 text-amber-800',
  confirmado: 'bg-blue-100 text-blue-800',
  enviado: 'bg-indigo-100 text-indigo-800',
  entregado: 'bg-emerald-100 text-emerald-800',
  devuelto: 'bg-purple-100 text-purple-800',
  cancelado: 'bg-zinc-200 text-zinc-700'
};

const CHANNEL_LABELS: Record<OrderChannel, string> = {
  whatsapp: 'WhatsApp',
  tienda: 'Tienda física',
  otro: 'Otro'
};

interface OrdersScreenProps {
  orders: Order[];
  products: CmsProduct[];
  packages?: CmsPackage[];
  onCreateOrder: AdminBackend['createOrder'];
  onChangeStatus: AdminBackend['updateOrderStatus'];
  onNotify: (message: string, isError?: boolean) => void;
}

export function OrdersScreen({
  orders,
  products,
  packages = [],
  onCreateOrder,
  onChangeStatus,
  onNotify
}: OrdersScreenProps) {
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [channel, setChannel] = useState<OrderChannel>('whatsapp');
  const [status, setStatus] = useState<OrderStatus>('pendiente');
  const [notes, setNotes] = useState('');
  const operation = useRef('');
  const submitting = useRef(false);
  const [items, setItems] = useState<OrderItem[]>([]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    return orders.filter(order => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!q) return true;
      const hay = normalize(`${order.code} ${order.customerName} ${order.customerPhone}`);
      return q.split(' ').every(w => hay.includes(w));
    });
  }, [orders, statusFilter, query]);

  const activeRevenue = orders
    .filter(o => o.status !== 'cancelado' && o.status !== 'devuelto')
    .reduce((sum, o) => sum + o.total, 0);

  function openNewOrder() {
    const first = products.find(p => p.active);
    setCustomerName('');
    setCustomerPhone('');
    setChannel('whatsapp');
    setStatus('pendiente');
    setNotes('');
    let previous: string | null = null;
    try { previous = sessionStorage.getItem(RETRY_KEY); } catch { /* Sin persistencia. */ }
    const existing = orders.find(order => order.id === 'ord_' + previous);
    if (previous && existing) {
      rememberOperation();
      onNotify('El pedido ' + existing.code + ' ya fue guardado. Revisa el historial.');
      return;
    }
    operation.current = previous ?? crypto.randomUUID();
    setItems(first ? [{ productId: first.id, name: first.name, price: first.price, quantity: 1 }] : []);
    setModalOpen(true);
  }

  const activePackages = useMemo(
    () => packages.filter(p => !p.archived && p.active && p.items.length > 0),
    [packages]
  );

  function addLine() {
    const used = new Set(items.map(i => i.productId));
    const next = products.find(p => p.active && !used.has(p.id)) ?? products.find(p => p.active);
    if (next) {
      setItems(prev => [...prev, { productId: next.id, name: next.name, price: next.price, quantity: 1 }]);
      return;
    }
    const pkg = activePackages[0];
    if (pkg) setItems(prev => [...prev, orderItemFromPackage(pkg, 1)]);
  }

  function updateLineProduct(index: number, selectionId: string) {
    if (selectionId.startsWith(PACKAGE_CART_PREFIX)) {
      const pkgId = selectionId.slice(PACKAGE_CART_PREFIX.length);
      const pkg = activePackages.find(p => p.id === pkgId);
      if (!pkg) return;
      setItems(prev => prev.map((item, i) =>
        i === index ? orderItemFromPackage(pkg, item.quantity) : item
      ));
      return;
    }
    const prod = products.find(p => p.id === selectionId);
    if (!prod) return;
    setItems(prev => prev.map((item, i) =>
      i === index ? { productId: prod.id, name: prod.name, price: prod.price, quantity: item.quantity } : item
    ));
  }

  function updateLineQuantity(index: number, quantity: number) {
    setItems(prev => prev.map((item, i) =>
      i === index ? { ...item, quantity: Math.max(1, Math.min(999, quantity || 1)) } : item
    ));
  }

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!items.length) {
      onNotify('Agrega al menos un producto al pedido.', true);
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    try {
      rememberOperation(operation.current);
      const result = await onCreateOrder({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        channel,
        status,
        items,
        notes: notes.trim(),
        operationId: operation.current
      });
      rememberOperation();
      setModalOpen(false);
      onNotify(result.publication === 'pending' ? 'Pedido guardado. Publicación pendiente.' : 'Pedido registrado correctamente.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo crear el pedido.', true);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function handleStatus(order: Order, nextStatus: OrderStatus) {
    try {
      const received = nextStatus === 'devuelto';
      if (received && !window.confirm('¿Recibiste físicamente todos los productos en condiciones de volver al inventario?')) return;
      const result = await onChangeStatus(order, nextStatus, received);
      if (result.publication === 'pending') {
        onNotify('Pedido actualizado. Publicación pendiente.');
        return;
      }
      onNotify(`Pedido ${order.code} actualizado a ${STATUS_LABELS[nextStatus]}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar el estado.', true);
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="cms-orders-heading">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 id="cms-orders-heading" className="text-2xl font-bold tracking-tight text-[#131411]">
            Pedidos
          </h2>
          <p className="text-sm text-[#656863]">
            {orders.length} pedido{orders.length === 1 ? '' : 's'} · Total activo {money(activeRevenue)}
          </p>
        </div>
        <button
          type="button"
          onClick={openNewOrder}
          disabled={!products.length}
          data-testid="new-order-btn"
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Nuevo pedido
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <label className="relative flex-1">
          <Search className="w-4 h-4 text-[#656863] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar por código, cliente o teléfono..."
            aria-label="Buscar pedidos"
            className="w-full h-10 pl-10 pr-3.5 rounded-full bg-white border border-[#e5e6e3] text-sm"
          />
        </label>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as OrderStatus | 'all')}
          aria-label="Filtrar pedidos por estado"
          className="h-10 px-4 rounded-full bg-white border border-[#e5e6e3] text-sm font-medium"
        >
          <option value="all">Todos los estados</option>
          {ORDER_STATUSES.map(st => (
            <option key={st} value={st}>{STATUS_LABELS[st]}</option>
          ))}
        </select>
      </div>

      {!filtered.length ? (
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-8 text-center text-sm text-[#656863]">
          {orders.length
            ? 'No hay pedidos que coincidan con el filtro.'
            : 'Aún no hay pedidos registrados. Crea un pedido desde una cotización de WhatsApp.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(order => {
            const digits = order.customerPhone.replace(/\D/g, '');
            const waUrl = digits
              ? `https://wa.me/${digits}?text=${encodeURIComponent(orderWhatsAppSummary(order))}`
              : '';
            return (
              <article
                key={order.id}
                data-testid={`cms-order-${order.id}`}
                className="bg-white border border-[#e5e6e3] rounded-3xl p-5 space-y-3"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-full bg-[#f5f5f5] text-[#131411]">
                        {order.code}
                      </span>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${STATUS_STYLES[order.status]}`}>
                        {STATUS_LABELS[order.status]}
                      </span>
                      <span className="text-xs text-[#656863]">
                        {CHANNEL_LABELS[order.channel]} · {new Date(order.createdAt).toLocaleDateString('es-SV')}
                      </span>
                      {order.stockDeducted && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#bdfa39]/60 text-[#131411]">
                          Stock descontado
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-base text-[#131411]">
                      {order.customerName} · <span className="text-sm font-normal text-[#656863]">{order.customerPhone}</span>
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-lg font-bold text-[#131411] mr-1">{money(order.total)}</strong>
                    <select
                      disabled={!transitions[order.status].length}
                      value={order.status}
                      aria-label={`Estado de ${order.code}`}
                      onChange={e => void handleStatus(order, e.target.value as OrderStatus)}
                      className="h-9 px-3 rounded-full bg-[#f5f5f5] border border-[#e5e6e3] text-xs font-semibold"
                    >
                      {[order.status, ...transitions[order.status]].map(st => (
                        <option key={st} value={st}>{STATUS_LABELS[st]}</option>
                      ))}
                    </select>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Contactar por WhatsApp a ${order.customerName}`}
                        className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 grid place-items-center"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                </div>

                <ul className="text-xs text-[#656863] space-y-1 border-t border-[#e5e6e3] pt-3">
                  {order.items.map((item, idx) => (
                    <li key={`${item.productId}-${idx}`} className="space-y-0.5">
                      <div className="flex justify-between gap-2">
                        <span>
                          {item.quantity} × {item.name}
                          {item.packageId && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#f5f5f5] text-[10px] font-semibold text-[#131411]">
                              Paquete
                            </span>
                          )}
                        </span>
                        <span className="font-medium text-[#131411]">{money(item.price * item.quantity)}</span>
                      </div>
                      {item.components && (
                        <p className="text-[11px] text-[#656863] pl-3">
                          Componentes: {item.components.map(c => `${c.quantity} × ${products.find(p => p.id === c.productId)?.name ?? c.productId}`).join(', ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>

                {order.notes && (
                  <p className="text-xs text-[#656863] bg-[#f5f5f5] rounded-xl px-3 py-2">
                    Nota: {order.notes}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-modal-title"
            className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white rounded-3xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="order-modal-title" className="text-xl font-bold text-[#131411]">
                Registrar pedido
              </h3>
              <button
                type="button"
                disabled={saving} onClick={() => setModalOpen(false)}
                aria-label="Cerrar formulario"
                className="w-9 h-9 rounded-full bg-[#f5f5f5] grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Cliente *</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={customerName}
                    onChange={e => setCustomerName(e.target.value)}
                    placeholder="Ana López"
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Teléfono / WhatsApp *</span>
                  <input
                    type="tel"
                    required
                    minLength={6}
                    maxLength={30}
                    value={customerPhone}
                    onChange={e => setCustomerPhone(e.target.value)}
                    placeholder="50370001122"
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Canal</span>
                  <select
                    value={channel}
                    onChange={e => setChannel(e.target.value as OrderChannel)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  >
                    {ORDER_CHANNELS.map(ch => (
                      <option key={ch} value={ch}>{CHANNEL_LABELS[ch]}</option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Estado inicial</span>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value as OrderStatus)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  >
                    {ORDER_STATUSES.filter(st => st === 'pendiente' || st === 'confirmado').map(st => (
                      <option key={st} value={st}>{STATUS_LABELS[st]}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#131411]">Productos del pedido</span>
                  <button
                    type="button"
                    onClick={addLine}
                    className="text-xs font-semibold underline cursor-pointer"
                  >
                    + Agregar línea
                  </button>
                </div>

                <div className="space-y-2">
                  {items.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_84px_auto] gap-2 items-center">
                      <select
                        value={item.productId}
                        onChange={e => updateLineProduct(idx, e.target.value)}
                        aria-label={`Producto línea ${idx + 1}`}
                        className="h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm min-w-0"
                      >
                        <optgroup label="Productos">
                          {products.filter(p => p.active).map(p => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({money(p.price)} · Stock: {p.stock})
                            </option>
                          ))}
                        </optgroup>
                        {activePackages.length > 0 && (
                          <optgroup label="Paquetes Emprendedores">
                            {activePackages.map(pkg => (
                              <option key={pkg.id} value={packageCartId(pkg.id)}>
                                Paquete {pkg.name} ({money(pkg.price)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={item.quantity}
                        onChange={e => updateLineQuantity(idx, Number(e.target.value))}
                        aria-label={`Cantidad línea ${idx + 1}`}
                        className="h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm text-center"
                      />
                      <button
                        type="button"
                        onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                        disabled={items.length <= 1}
                        aria-label="Quitar línea"
                        className="w-9 h-10 rounded-xl bg-[#f5f5f5] grid place-items-center disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#131411]">Notas / dirección de entrega</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Entrega en San Salvador..."
                  className="w-full p-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                />
              </label>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#f5f5f5]">
                <span className="text-sm">El stock se descuenta al confirmar el pedido.</span>
                <div className="text-sm">
                  Total estimado: <strong className="text-base">{money(computeOrderTotal(items))}</strong>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving} onClick={() => setModalOpen(false)}
                  className="h-10 px-5 rounded-full border border-[#e5e6e3] text-sm font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-6 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Guardando...' : 'Crear pedido'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
