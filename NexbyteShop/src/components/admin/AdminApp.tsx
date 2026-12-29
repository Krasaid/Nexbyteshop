import { useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  Check,
  ClipboardList,
  Calculator,
  ExternalLink,
  LogOut,
  Package,
  RefreshCw,
  Sparkles,
  Tags
} from 'lucide-react';
import type { AdminSession } from '../../services/auth';
import type { CmsCategory, CmsPackage, CmsProduct, Featured, Order } from '../../types/shop';
import { AdminLogin } from './AdminLogin';
import { CategoriesScreen } from './CategoriesScreen';
import { OrdersScreen } from './OrdersScreen';
import { PackagesScreen } from './PackagesScreen';
import { PricingScreen } from './PricingScreen';
import { ProductsScreen } from './ProductsScreen';
import { StockScreen } from './StockScreen';
import { resolveAdminBackend, type AdminBackend } from './backend';

type AdminTab = 'products' | 'pricing' | 'categories' | 'packages' | 'orders' | 'stock';

export function AdminApp({ backend: customBackend }: { backend?: AdminBackend }) {
  const backend = useMemo(() => customBackend ?? resolveAdminBackend(), [customBackend]);

  const [session, setSession] = useState<AdminSession>({ status: 'loading' });
  const adminId = session.status === 'authenticated' ? session.user.uid : null;
  const [tab, setTab] = useState<AdminTab>('products');
  const [categories, setCategories] = useState<CmsCategory[]>([]);
  const [products, setProducts] = useState<CmsProduct[]>([]);
  const [packages, setPackages] = useState<CmsPackage[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [featured, setFeatured] = useState<Featured[]>([]);
  const [pending, setPending] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);

  function notify(message: string, isError = false) {
    setToast({ message, isError });
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    try {
      return backend.subscribeAuth(setSession);
    } catch (err) {
      setInitError(err instanceof Error ? err.message : 'No se pudo inicializar Firebase Auth.');
      return undefined;
    }
  }, [backend]);

  useEffect(() => {
    if (!adminId) return;
    const onError = (err: Error) => notify(`Error de Firestore: ${err.message}`, true);
    const unsubs = [
      backend.watchPending(setPending, onError),
      backend.watchCategories(setCategories, onError),
      backend.watchProducts(setProducts, onError),
      backend.watchPackages(setPackages, onError),
      backend.watchOrders(setOrders, onError),
      backend.watchFeaturedSlides(setFeatured, onError)
    ];
    return () => {
      unsubs.forEach(unsub => unsub());
      setCategories([]);
      setProducts([]);
      setPackages([]);
      setOrders([]);
      setFeatured([]);
      setPending(null);
      setToast(null);
      setTab('products');
    };
  }, [backend, adminId]);

  async function handlePublish() {
    setSyncing(true);
    try {
      await backend.publishStorefront();
      notify('Catálogo público sincronizado con la tienda.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo publicar el catálogo.', true);
    } finally {
      setSyncing(false);
    }
  }

  if (initError) {
    return (
      <div className="min-h-dvh grid place-items-center p-4 bg-[#f7f8f6]">
        <div role="alert" className="max-w-md w-full bg-white border border-red-200 rounded-3xl p-6 space-y-3 text-sm">
          <h1 className="text-lg font-bold text-red-700">Error de configuración de Firebase</h1>
          <p className="text-[#656863]">
            Verifica que <code>PUBLIC_FIREBASE_API_KEY</code> esté definida en <code>.env</code> antes de compilar.
          </p>
          <p className="font-mono text-xs text-red-700 break-words">{initError}</p>
        </div>
      </div>
    );
  }

  if (session.status === 'loading') {
    return (
      <div className="min-h-dvh grid place-items-center bg-[#f7f8f6] text-sm text-[#656863]">
        Verificando sesión...
      </div>
    );
  }

  if (session.status === 'unauthenticated') {
    return <AdminLogin mode="login" onLogin={backend.login} onLogout={backend.logout} />;
  }

  if (session.status === 'unauthorized') {
    return (
      <AdminLogin
        mode="unauthorized"
        user={session.user}
        onLogin={backend.login}
        onLogout={backend.logout}
      />
    );
  }

  const lowStockAlerts = products.filter(p => p.stock <= p.minStock).length;
  const categoryIds = new Set(categories.map(c => c.id));
  const orphans = products.filter(p => !categoryIds.has(p.category));
  const pendingOrders = orders.filter(o => o.status === 'pendiente').length;
  const activePackages = packages.filter(p => !p.archived && p.active).length;

  const tabs: { id: AdminTab; label: string; icon: typeof Package; badge?: number }[] = [
    { id: 'products', label: 'Productos', icon: Package },
    { id: 'pricing', label: 'Precios y ganancias', icon: Calculator },
    { id: 'categories', label: 'Categorías', icon: Tags },
    { id: 'packages', label: 'Paquetes Emprendedores', icon: Sparkles, badge: activePackages },
    { id: 'orders', label: 'Pedidos', icon: ClipboardList, badge: pendingOrders },
    { id: 'stock', label: 'Stock', icon: Boxes, badge: lowStockAlerts }
  ];

  return (
    <div className="min-h-dvh bg-[#f7f8f6] text-[#131411]">
      <header className="sticky top-0 z-20 bg-white border-b border-[#e5e6e3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <a href="/admin" className="inline-flex items-center gap-2 font-extrabold text-lg tracking-tight shrink-0">
              <img src="/logo.svg" alt="" width={30} height={30} />
              <span>NexbyteShop</span>
            </a>
            <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#bdfa39] text-[#131411]">
              CMS
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handlePublish()}
              data-testid="publish-catalog-btn"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#f5f5f5] border border-[#e5e6e3] text-xs font-semibold cursor-pointer disabled:opacity-45"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Sincronizar tienda</span>
            </button>

            <a
              href="/"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#e5e6e3] text-xs font-semibold hover:bg-[#f5f5f5]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ver tienda</span>
            </a>

            <button
              type="button"
              onClick={() => void backend.logout()}
              data-testid="logout-btn"
              aria-label="Cerrar sesión"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#131411] text-white text-xs font-semibold cursor-pointer hover:opacity-90"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>

        <nav aria-label="Secciones del CMS" className="max-w-7xl mx-auto px-4 sm:px-6 pb-3 flex items-center justify-between gap-3 overflow-x-auto">
          <div className="flex items-center gap-2">
            {tabs.map(({ id, label, icon: Icon, badge }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-tab={id}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-semibold whitespace-nowrap cursor-pointer border transition ${
                    active
                      ? 'bg-[#131411] text-white border-[#131411]'
                      : 'bg-white text-[#131411] border-[#e5e6e3] hover:bg-[#f5f5f5]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                  {Boolean(badge) && (
                    <span
                      className={`min-w-5 h-5 px-1.5 rounded-full text-xs font-bold grid place-items-center ${
                        active ? 'bg-[#bdfa39] text-[#131411]' : 'bg-[#f5f5f5] text-[#131411]'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <span className="hidden lg:inline text-xs text-[#656863] truncate">
            Sesión: {session.user.email}
          </span>
        </nav>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {orphans.length > 0 && <div role="alert" className="mb-4 rounded-xl bg-red-100 p-4 text-sm break-words">
          Revisa la categoría de estos productos antes de publicar ({orphans.length}){' '}
          {orphans.map(p => p.id + ' (#' + p.category + ')').join(', ')}
        </div>}
        {pending !== null && <div role="status" className="mb-4 rounded-xl bg-amber-100 p-4 text-sm">
          Cambios guardados. Revisión {pending} pendiente de sincronización.
          <button className="ml-2 font-bold underline" disabled={syncing} onClick={handlePublish}>Reintentar publicación</button>
        </div>}
        {tab === 'products' && (
          <ProductsScreen
            packages={packages}
            products={products}
            categories={categories}
            featured={featured}
            onSave={backend.saveProduct}
            onDeactivate={backend.deactivateProduct}
            onNotify={notify}
          />
        )}

        {tab === 'pricing' && (
          <PricingScreen products={products} onSave={backend.saveProduct} onNotify={notify} />
        )}

        {tab === 'categories' && (
          <CategoriesScreen
            categories={categories}
            products={products}
            onSave={backend.saveCategory}
            onDelete={backend.deleteCategory}
            onNotify={notify}
          />
        )}

        {tab === 'packages' && (
          <PackagesScreen
            packages={packages}
            products={products}
            onSave={backend.savePackage}
            onArchive={backend.archivePackage}
            onNotify={notify}
          />
        )}

        {tab === 'orders' && (
          <OrdersScreen
            orders={orders}
            products={products}
            packages={packages}
            onCreateOrder={backend.createOrder}
            onChangeStatus={backend.updateOrderStatus}
            onNotify={notify}
          />
        )}

        {tab === 'stock' && (
          <StockScreen
            products={products}
            categories={categories}
            onUpdateStock={backend.updateStock}
            onNotify={notify}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          data-testid="cms-toast"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-2xl shadow-lg flex items-center gap-2.5 text-sm font-medium ${
            toast.isError ? 'bg-red-700 text-white' : 'bg-[#131411] text-white'
          }`}
        >
          <Check className="w-4 h-4 shrink-0 text-[#bdfa39]" />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
