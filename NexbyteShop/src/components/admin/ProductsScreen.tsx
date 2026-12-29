import { useMemo, useState, type SyntheticEvent } from 'react';
import { Edit3, EyeOff, Plus, Search, Sparkles, X } from 'lucide-react';
import type { CmsCategory, CmsPackage, CmsProduct, Featured } from '../../types/shop';
import { categoryName, money, normalize, resolveImage, slugify } from '../../utils/shop';
import { checkDeactivation, featuredTitle, parseUnitPrice, resolveProductCost } from '../../services/cms-logic';
import { PriceFields, priceFields } from './PricingScreen';
import { ImageField } from './ImageField';

interface ProductsScreenProps {
  products: CmsProduct[];
  packages: CmsPackage[];
  categories: CmsCategory[];
  featured: Featured[];
  onSave: (product: CmsProduct, slide: Featured | null) => Promise<'pending' | 'published'>;
  onDeactivate: (product: CmsProduct) => Promise<'pending' | 'published'>;
  onNotify: (message: string, isError?: boolean) => void;
}

interface ProductFormState {
  isNew: boolean;
  updatedAt: number;
  id: string;
  name: string;
  category: number;
  priceDollars: string;
  costDollars: string;
  img: string;
  badge: string;
  desc: string;
  stock: string;
  minStock: string;
  active: boolean;
  isFeatured: boolean;
  tag: string;
  title: string;
  subtitle: string;
}

function emptyForm(categories: CmsCategory[]): ProductFormState {
  return {
    isNew: true,
    updatedAt: 0,
    id: '',
    name: '',
    category: categories[0]?.id ?? 1,
    priceDollars: '0.00',
    costDollars: '',
    img: 'product-0',
    badge: '',
    desc: '',
    stock: '0',
    minStock: '3',
    active: true,
    isFeatured: false,
    tag: 'Destacado',
    title: '',
    subtitle: ''
  };
}

function toFormState(product: CmsProduct, slide?: Featured): ProductFormState {
  return {
    isNew: false,
    updatedAt: product.updatedAt,
    id: product.id,
    name: product.name,
    category: product.category,
    ...priceFields(product),
    img: product.img,
    badge: product.badge ?? '',
    desc: product.desc,
    stock: String(product.stock),
    minStock: String(product.minStock),
    active: product.active,
    isFeatured: Boolean(slide),
    tag: slide?.tag ?? 'Destacado',
    title: slide?.title ?? '',
    subtitle: slide?.subtitle ?? ''
  };
}

export function ProductsScreen({
  products,
  packages,
  categories,
  featured,
  onSave,
  onDeactivate,
  onNotify
}: ProductsScreenProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(0);
  const [form, setForm] = useState<ProductFormState | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const featuredMap = useMemo(() => new Map(featured.map(f => [f.id, f])), [featured]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    return products.filter(p => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      const hay = normalize(`${p.id} ${p.name} ${p.desc} ${categoryName(categories, p.category)}`);
      return q.split(' ').every(w => hay.includes(w));
    });
  }, [products, categories, query, categoryFilter]);

  const activeCount = products.filter(p => p.active).length;

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form || uploading || saving) return;

    const id = form.isNew ? (form.id.trim() || slugify(form.name)) : form.id;
    const price = parseUnitPrice(form.priceDollars);
    const cost = parseUnitPrice(form.costDollars);
    const stock = Number(form.stock);
    const minStock = Number(form.minStock);

    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) {
      onNotify('El ID debe usar solo letras, números, guiones o guion bajo.', true);
      return;
    }
    if (form.isNew && products.some(p => p.id === id)) {
      onNotify(`Ya existe un producto con el ID "${id}".`, true);
      return;
    }
    if (price === undefined) {
      onNotify('Ingresa un precio válido en dólares.', true);
      return;
    }
    if (form.costDollars && cost === undefined) {
      onNotify('Ingresa un costo interno válido en dólares.', true);
      return;
    }
    if (!Number.isInteger(stock) || stock < 0 || !Number.isInteger(minStock) || minStock < 0) {
      onNotify('Stock y stock mínimo deben ser enteros mayores o iguales a 0.', true);
      return;
    }

    const payload: CmsProduct = {
      id,
      name: form.name.trim(),
      category: Number(form.category),
      price,
      ...(cost !== undefined ? { cost } : {}),
      img: form.img.trim(),
      desc: form.desc.trim(),
      stock,
      minStock,
      active: form.active,
      updatedAt: form.updatedAt,
      ...(form.badge.trim() ? { badge: form.badge.trim() } : {})
    };

    const slide: Featured | null = form.isFeatured
      ? {
          id,
          tag: form.tag.trim() || 'Destacado',
          title: form.title.trim() || featuredTitle(payload.name),
          subtitle: form.subtitle.trim() || categoryName(categories, payload.category)
        }
      : null;

    setSaving(true);
    try {
      if (!payload.active) checkDeactivation(id, packages);
      const publication = await onSave(payload, slide);
      setForm(null);
      onNotify(publication === 'pending' ? 'Cambios guardados. Publicación pendiente.' : form.isNew ? 'Producto creado y publicado.' : 'Producto actualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo guardar el producto.', true);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(product: CmsProduct) {
    try {
      checkDeactivation(product.id, packages);
      if (!window.confirm(`¿Desactivar "${product.name}" y retirarlo de la tienda?`)) return;
      const publication = await onDeactivate(product);
      onNotify(publication === 'pending' ? 'Cambios guardados. Publicación pendiente.' : 'Producto desactivado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo desactivar el producto.', true);
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="cms-products-heading">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 id="cms-products-heading" className="text-2xl font-bold tracking-tight text-[#131411]">
            Productos
          </h2>
          <p className="text-sm text-[#656863]">
            {products.length} total · {activeCount} activos en tienda · {featured.length} destacados
          </p>
        </div>
        <button
          type="button"
          onClick={() => setForm(emptyForm(categories))}
          disabled={!categories.length}
          data-testid="new-product-btn"
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Nuevo producto
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <label className="relative flex-1">
          <Search className="w-4 h-4 text-[#656863] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar por nombre, ID o descripción..."
            aria-label="Buscar productos en CMS"
            className="w-full h-10 pl-10 pr-3.5 rounded-full bg-white border border-[#e5e6e3] text-sm"
          />
        </label>
        <select
          value={categoryFilter}
          onChange={e => setCategoryFilter(Number(e.target.value))}
          aria-label="Filtrar por categoría"
          className="h-10 px-4 rounded-full bg-white border border-[#e5e6e3] text-sm font-medium"
        >
          <option value={0}>Todas las categorías</option>
          {categories.map(cat => (
            <option key={cat.id} value={cat.id}>{cat.name}</option>
          ))}
        </select>
      </div>

      {!filtered.length ? (
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-8 text-center text-sm text-[#656863]">
          {products.length
            ? 'Ningún producto coincide con el filtro actual.'
            : 'No hay productos en Firestore todavía. Crea el primero.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(product => {
            const slide = featuredMap.get(product.id);
            const low = product.stock <= product.minStock;
            return (
              <article
                key={product.id}
                data-testid={`cms-product-${product.id}`}
                className="bg-white border border-[#e5e6e3] rounded-3xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-20 h-20 rounded-2xl bg-[#f5f5f5] grid place-items-center overflow-hidden shrink-0">
                    <img
                      src={resolveImage(product.img)}
                      alt={product.name}
                      className="w-14 h-14 object-contain mix-blend-multiply"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#f5f5f5] text-[#656863]">
                        {categoryName(categories, product.category)}
                      </span>
                      {slide && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#bdfa39] text-[#131411]">
                          <Sparkles className="w-3 h-3" />
                          Destacado
                        </span>
                      )}
                      {!product.active && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-700">
                          <EyeOff className="w-3 h-3" />
                          Oculto
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-[#131411] truncate">{product.name}</h3>
                    <p className="text-xs font-mono text-[#656863] truncate">ID: {product.id}</p>
                  </div>
                </div>

                <p className="text-xs text-[#656863] line-clamp-2 flex-1">{product.desc}</p>

                <div className="flex items-center justify-between pt-2 border-t border-[#e5e6e3]">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-base font-bold text-[#131411]">{money(product.price)}</strong>
                    {resolveProductCost(product) !== undefined && (
                      <span className="text-[11px] font-medium text-[#656863]">
                        Costo: {money(resolveProductCost(product)!)}
                      </span>
                    )}
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                        product.stock === 0
                          ? 'bg-red-100 text-red-700'
                          : low
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      Stock: {product.stock}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setForm(toFormState(product, slide))}
                      aria-label={`Editar ${product.name}`}
                      className="w-9 h-9 rounded-full bg-[#f5f5f5] hover:bg-[#e5e6e3] grid place-items-center cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!product.active}
                      onClick={() => void handleDeactivate(product)}
                      aria-label={`Desactivar ${product.name}`}
                      className="w-9 h-9 rounded-full bg-[#f5f5f5] hover:bg-red-100 hover:text-red-700 grid place-items-center cursor-pointer"
                    >
                      <EyeOff className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
            className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white rounded-3xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="product-modal-title" className="text-xl font-bold text-[#131411]">
                {form.isNew ? 'Nuevo producto' : `Editar: ${form.name}`}
              </h3>
              <button
                type="button"
                disabled={uploading || saving} onClick={() => setForm(null)}
                aria-label="Cerrar formulario"
                className="w-9 h-9 rounded-full bg-[#f5f5f5] grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Nombre *</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={form.name}
                    onChange={e => {
                      const name = e.target.value;
                      setForm(prev => prev ? {
                        ...prev,
                        name,
                        ...(prev.isNew ? { id: slugify(name) } : {})
                      } : null);
                    }}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">ID único (slug) *</span>
                  <input
                    type="text"
                    required
                    disabled={!form.isNew}
                    value={form.id}
                    onChange={e => setForm(prev => prev ? { ...prev, id: e.target.value } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm font-mono disabled:opacity-60"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Categoría *</span>
                  <select
                    value={form.category}
                    onChange={e => setForm(prev => prev ? { ...prev, category: Number(e.target.value) } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  >
                    {categories.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </label>

                <fieldset className="sm:col-span-2 min-w-0 rounded-2xl border border-[#e5e6e3] p-3">
                  <legend className="px-1 text-sm font-semibold">Precios y ganancias por unidad</legend>
                  <PriceFields values={form} onChange={patch => setForm(prev => prev ? { ...prev, ...patch } : null)} />
                  <p className="mt-2 text-xs text-[#656863]">Solo se publica el precio de venta. El margen se calcula sobre la venta.</p>
                </fieldset>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Stock actual *</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={form.stock}
                    onChange={e => setForm(prev => prev ? { ...prev, stock: e.target.value } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Alerta de stock mínimo *</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={form.minStock}
                    onChange={e => setForm(prev => prev ? { ...prev, minStock: e.target.value } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>
              </div>

              <ImageField
                onBusy={setUploading}
                value={form.img}
                onChange={img => setForm(prev => prev ? { ...prev, img } : null)}
                suggestedName={form.id || form.name}
                onNotify={onNotify}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Etiqueta opcional (ej. Nuevo)</span>
                  <input
                    type="text"
                    maxLength={30}
                    value={form.badge}
                    onChange={e => setForm(prev => prev ? { ...prev, badge: e.target.value } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.active}
                      onChange={e => setForm(prev => prev ? { ...prev, active: e.target.checked } : null)}
                      className="w-4 h-4 accent-[#131411]"
                    />
                    Visible en tienda
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isFeatured}
                      onChange={e => setForm(prev => prev ? { ...prev, isFeatured: e.target.checked } : null)}
                      className="w-4 h-4 accent-[#131411]"
                    />
                    Destacar en carrusel
                  </label>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#131411]">Descripción *</span>
                <textarea
                  required
                  rows={3}
                  maxLength={1000}
                  value={form.desc}
                  onChange={e => setForm(prev => prev ? { ...prev, desc: e.target.value } : null)}
                  className="w-full p-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                />
              </label>

              {form.isFeatured && (
                <div className="p-4 rounded-2xl bg-[#f5f5f5] border border-[#e5e6e3] space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#131411]">
                    Textos del carrusel principal
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#656863]">Etiqueta</span>
                      <input
                        type="text"
                        maxLength={40}
                        value={form.tag}
                        onChange={e => setForm(prev => prev ? { ...prev, tag: e.target.value } : null)}
                        className="w-full h-9 px-3 rounded-lg bg-white border border-[#e5e6e3] text-sm"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#656863]">Titular</span>
                      <input
                        type="text"
                        maxLength={70}
                        placeholder={featuredTitle(form.name)}
                        value={form.title}
                        onChange={e => setForm(prev => prev ? { ...prev, title: e.target.value } : null)}
                        className="w-full h-9 px-3 rounded-lg bg-white border border-[#e5e6e3] text-sm"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#656863]">Subtítulo</span>
                      <input
                        type="text"
                        maxLength={100}
                        value={form.subtitle}
                        onChange={e => setForm(prev => prev ? { ...prev, subtitle: e.target.value } : null)}
                        className="w-full h-9 px-3 rounded-lg bg-white border border-[#e5e6e3] text-sm"
                      />
                    </label>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={uploading || saving} onClick={() => setForm(null)}
                  className="h-10 px-5 rounded-full border border-[#e5e6e3] text-sm font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="h-10 px-6 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Guardando...' : 'Guardar producto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
