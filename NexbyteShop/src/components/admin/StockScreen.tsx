import { useMemo, useState } from 'react';
import { AlertTriangle, Minus, Plus, Save, Search } from 'lucide-react';
import type { CmsCategory, CmsProduct } from '../../types/shop';
import { categoryName, normalize, resolveImage } from '../../utils/shop';

type StockFilter = 'all' | 'low' | 'out';

interface StockScreenProps {
  products: CmsProduct[];
  categories: CmsCategory[];
  onUpdateStock: (product: CmsProduct, stock: number, minStock: number) => Promise<'pending' | 'published'>;
  onNotify: (message: string, isError?: boolean) => void;
}

export function StockScreen({
  products,
  categories,
  onUpdateStock,
  onNotify
}: StockScreenProps) {
  const [filter, setFilter] = useState<StockFilter>('all');
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { stock: string; minStock: string; updatedAt: number }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const totalUnits = products.reduce((sum, p) => sum + p.stock, 0);
  const lowCount = products.filter(p => p.stock > 0 && p.stock <= p.minStock).length;
  const outCount = products.filter(p => p.stock === 0).length;

  const filtered = useMemo(() => {
    const q = normalize(query);
    return products.filter(p => {
      if (filter === 'low' && !(p.stock > 0 && p.stock <= p.minStock)) return false;
      if (filter === 'out' && p.stock !== 0) return false;
      if (!q) return true;
      const hay = normalize(`${p.id} ${p.name} ${categoryName(categories, p.category)}`);
      return q.split(' ').every(w => hay.includes(w));
    });
  }, [products, categories, filter, query]);

  async function saveRow(product: CmsProduct, nextStock: number, nextMinStock: number) {
    if (!Number.isInteger(nextStock) || nextStock < 0 || !Number.isInteger(nextMinStock) || nextMinStock < 0) {
      onNotify('Las cantidades de stock deben ser enteros mayores o iguales a 0.', true);
      return;
    }
    setSavingId(product.id);
    try {
      const draft = drafts[product.id];
      if (draft && draft.updatedAt !== product.updatedAt) {
        setDrafts(prev => {
          const copy = { ...prev };
          delete copy[product.id];
          return copy;
        });
        throw new Error('Las existencias cambiaron. Revisa la cantidad actual antes de ajustar.');
      }
      const publication = await onUpdateStock(product, nextStock, nextMinStock);
      setDrafts(prev => {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      onNotify(publication === 'pending' ? 'Cambios guardados. Publicación pendiente.' : `Stock de ${product.name} actualizado (${nextStock}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar el stock.', true);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="cms-stock-heading">
      <div>
        <h2 id="cms-stock-heading" className="text-2xl font-bold tracking-tight text-[#131411]">
          Control de stock
        </h2>
        <p className="text-sm text-[#656863]">
          Ajusta existencias en tiempo real y define umbrales de alerta por producto.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-4">
          <span className="text-xs font-medium text-[#656863]">Unidades totales</span>
          <p className="text-2xl font-bold text-[#131411] mt-1">{totalUnits}</p>
        </div>
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-4">
          <span className="text-xs font-medium text-[#656863]">Stock bajo</span>
          <p className="text-2xl font-bold text-amber-700 mt-1">{lowCount}</p>
        </div>
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-4">
          <span className="text-xs font-medium text-[#656863]">Agotados</span>
          <p className="text-2xl font-bold text-red-700 mt-1">{outCount}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex flex-wrap gap-2">
          {([
            ['all', `Todos (${products.length})`],
            ['low', `Stock bajo (${lowCount})`],
            ['out', `Agotados (${outCount})`]
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              className={`h-9 px-4 rounded-full text-xs font-semibold border cursor-pointer ${
                filter === key
                  ? 'bg-[#131411] text-white border-[#131411]'
                  : 'bg-white text-[#131411] border-[#e5e6e3]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="relative sm:w-72">
          <Search className="w-4 h-4 text-[#656863] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filtrar producto..."
            aria-label="Filtrar inventario"
            className="w-full h-9 pl-10 pr-3.5 rounded-full bg-white border border-[#e5e6e3] text-sm"
          />
        </label>
      </div>

      {!filtered.length ? (
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-8 text-center text-sm text-[#656863]">
          No hay productos en esta vista de inventario.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map(product => {
            const draft = drafts[product.id];
            const stockValue = draft ? draft.stock : String(product.stock);
            const minValue = draft ? draft.minStock : String(product.minStock);
            const dirty = draft && (draft.stock !== String(product.stock) || draft.minStock !== String(product.minStock));
            const isOut = product.stock === 0;
            const isLow = product.stock > 0 && product.stock <= product.minStock;
            const busy = savingId === product.id;

            return (
              <article
                key={product.id}
                data-testid={`cms-stock-${product.id}`}
                className="bg-white border border-[#e5e6e3] rounded-3xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-14 h-14 rounded-2xl bg-[#f5f5f5] grid place-items-center shrink-0 overflow-hidden">
                    <img
                      src={resolveImage(product.img)}
                      alt={product.name}
                      className="w-10 h-10 object-contain mix-blend-multiply"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-[#131411] truncate">{product.name}</h3>
                      {isOut ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          <AlertTriangle className="w-3 h-3" />
                          Agotado
                        </span>
                      ) : isLow ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          <AlertTriangle className="w-3 h-3" />
                          Stock bajo
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                          Disponible
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#656863]">
                      {categoryName(categories, product.category)} · ID: {product.id}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center border border-[#e5e6e3] rounded-full bg-[#f5f5f5]">
                    <button
                      type="button"
                      disabled={busy || product.stock <= 0}
                      onClick={() => void saveRow(product, Math.max(0, product.stock - 1), product.minStock)}
                      aria-label={`Restar una unidad a ${product.name}`}
                      className="w-9 h-9 grid place-items-center disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      aria-label={`Stock de ${product.name}`}
                      value={stockValue}
                      onChange={e => setDrafts(prev => ({
                        ...prev,
                        [product.id]: { updatedAt: draft?.updatedAt ?? product.updatedAt, stock: e.target.value, minStock: minValue }
                      }))}
                      className="w-16 h-9 bg-transparent text-center text-sm font-semibold border-0 outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void saveRow(product, product.stock + 1, product.minStock)}
                      aria-label={`Sumar una unidad a ${product.name}`}
                      className="w-9 h-9 grid place-items-center disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[#656863]">
                    <span>Mín:</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      aria-label={`Stock mínimo de ${product.name}`}
                      value={minValue}
                      onChange={e => setDrafts(prev => ({
                        ...prev,
                        [product.id]: { updatedAt: draft?.updatedAt ?? product.updatedAt, stock: stockValue, minStock: e.target.value }
                      }))}
                      className="w-16 h-9 px-2 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm text-center text-[#131411]"
                    />
                  </label>

                  <button
                    type="button"
                    disabled={busy || !dirty}
                    onClick={() => void saveRow(product, Number(stockValue), Number(minValue))}
                    data-testid={`save-stock-${product.id}`}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#131411] text-white text-xs font-semibold cursor-pointer disabled:opacity-35"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Guardar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
