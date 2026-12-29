import { useMemo, useState, type SyntheticEvent } from 'react';
import {
  Archive,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  PackageCheck,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { MAX_ACTIVE_PACKAGES } from '../../services/cms-packages';
import { type PackageMarginSummary, packageMarginSummary, resolveProductCost } from '../../services/cms-logic';
import type { CmsPackage, CmsProduct } from '../../types/shop';
import { CENTS_PER_DOLLAR, dollars, money, normalize, resolveImage, slugify } from '../../utils/shop';
import { ImageField } from './ImageField';

interface PackagesScreenProps {
  packages: CmsPackage[];
  products: CmsProduct[];
  onSave: (pkg: CmsPackage, create: boolean) => Promise<'pending' | 'published'>;
  onArchive: (id: string) => Promise<'pending' | 'published'>;
  onNotify: (message: string, isError?: boolean) => void;
}

interface PackageItemDraft {
  productId: string;
  quantity: number;
  suggestedResaleDollars: string;
}

interface PackageFormState {
  isNew: boolean;
  updatedAt: number;
  id: string;
  name: string;
  tagline: string;
  description: string;
  priceDollars: string;
  img: string;
  cta: 'contenido' | 'cotizar';
  recommended: boolean;
  active: boolean;
  items: PackageItemDraft[];
}

function PrivateMargin({ summary }: { summary: PackageMarginSummary }) {
  if (summary.marginCents === null) return <strong className="text-amber-800">Pendiente</strong>;
  return <strong className={summary.marginCents >= 0 ? 'text-emerald-700' : 'text-red-700'}>
    {money(summary.marginCents)}{summary.marginPercent !== null && ` (${summary.marginPercent}%)`}
  </strong>;
}

function defaultResaleDollars(product: CmsProduct | undefined): string {
  if (!product) return '0.00';
  return dollars(product.price).toFixed(2);
}

function emptyForm(products: CmsProduct[]): PackageFormState {
  const first = products.find(p => p.active);
  return {
    isNew: true,
    updatedAt: 0,
    id: '',
    name: '',
    tagline: 'Mayor variedad',
    description: 'Paquete de accesorios para emprender.',
    priceDollars: '35.00',
    img: '',
    cta: 'contenido',
    recommended: false,
    active: true,
    items: first
      ? [{ productId: first.id, quantity: 1, suggestedResaleDollars: defaultResaleDollars(first) }]
      : []
  };
}

function toFormState(pkg: CmsPackage, duplicate: boolean): PackageFormState {
  return {
    isNew: duplicate,
    updatedAt: duplicate ? 0 : pkg.updatedAt,
    id: duplicate ? `${pkg.id}-copia` : pkg.id,
    name: duplicate ? `${pkg.name} (copia)` : pkg.name,
    tagline: pkg.tagline,
    description: pkg.description,
    priceDollars: dollars(pkg.price).toFixed(2),
    img: pkg.img ?? '',
    cta: pkg.cta,
    recommended: duplicate ? false : pkg.recommended,
    active: duplicate ? false : pkg.active,
    items: pkg.items.map(item => ({
      productId: item.productId,
      quantity: item.quantity,
      suggestedResaleDollars: dollars(item.suggestedResalePrice).toFixed(2)
    }))
  };
}

export function PackagesScreen({
  packages,
  products,
  onSave,
  onArchive,
  onNotify
}: PackagesScreenProps) {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'current' | 'archived'>('current');
  const [form, setForm] = useState<PackageFormState | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const productsById = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const activeProducts = useMemo(() => products.filter(p => p.active), [products]);

  const currentPackages = packages.filter(p => !p.archived);
  const archivedPackages = packages.filter(p => p.archived);
  const activeCount = currentPackages.filter(p => p.active).length;

  const filtered = useMemo(() => {
    const source = view === 'archived' ? archivedPackages : currentPackages;
    const q = normalize(query);
    if (!q) return source;
    return source.filter(pkg => {
      const hay = normalize(`${pkg.id} ${pkg.name} ${pkg.tagline} ${pkg.description}`);
      return q.split(' ').every(w => hay.includes(w));
    });
  }, [view, currentPackages, archivedPackages, query]);

  const modalPreview = useMemo(() => {
    if (!form) return null;
    const price = Math.round(Number(form.priceDollars || 0) * CENTS_PER_DOLLAR);
    const items = form.items.map(item => ({
      productId: item.productId,
      quantity: Math.max(1, Math.min(99, item.quantity || 1)),
      suggestedResalePrice: Math.max(0, Math.round(Number(item.suggestedResaleDollars || 0) * CENTS_PER_DOLLAR))
    }));
    return packageMarginSummary(
      { price: Number.isFinite(price) && price >= 0 ? price : 0, items },
      productsById
    );
  }, [form, productsById]);

  function addComponent() {
    if (!form || form.items.length >= 6) return;
    const used = new Set(form.items.map(i => i.productId));
    const next = activeProducts.find(p => !used.has(p.id));
    if (!next) {
      onNotify('Todos los productos activos ya están incluidos en este paquete.', true);
      return;
    }
    setForm(prev => prev ? {
      ...prev,
      items: [
        ...prev.items,
        { productId: next.id, quantity: 1, suggestedResaleDollars: defaultResaleDollars(next) }
      ]
    } : null);
  }

  function updateComponent(index: number, patch: Partial<PackageItemDraft>) {
    setForm(prev => {
      if (!prev) return null;
      return {
        ...prev,
        items: prev.items.map((item, i) => {
          if (i !== index) return item;
          const next = { ...item, ...patch };
          if (patch.productId && patch.productId !== item.productId) {
            next.suggestedResaleDollars = defaultResaleDollars(productsById.get(patch.productId));
          }
          return next;
        })
      };
    });
  }

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form || uploading || saving) return;

    const id = form.isNew ? (form.id.trim() || slugify(form.name)) : form.id;
    const priceNum = Number(form.priceDollars);
    const price = Math.round(priceNum * CENTS_PER_DOLLAR);

    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) {
      onNotify('El ID del paquete debe usar solo letras, números, guiones o guion bajo.', true);
      return;
    }
    if (form.isNew && packages.some(p => p.id === id)) {
      onNotify(`Ya existe un paquete con el ID "${id}".`, true);
      return;
    }
    if (!Number.isFinite(priceNum) || price < 0) {
      onNotify('Ingresa un precio comercial válido en dólares.', true);
      return;
    }
    if (form.cta === 'contenido' && !form.items.length) {
      onNotify('Agrega al menos un producto al paquete.', true);
      return;
    }

    const seen = new Set<string>();
    const items: CmsPackage['items'] = [];
    for (const draft of form.items) {
      if (seen.has(draft.productId)) {
        onNotify('No repitas el mismo producto dentro del paquete.', true);
        return;
      }
      seen.add(draft.productId);
      const qty = Number(draft.quantity);
      const resaleNum = Number(draft.suggestedResaleDollars);
      const resale = Math.round(resaleNum * CENTS_PER_DOLLAR);
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
        onNotify('Las cantidades de componentes deben estar entre 1 y 99.', true);
        return;
      }
      if (!Number.isFinite(resaleNum) || resale < 0) {
        onNotify('Ingresa precios de reventa válidos.', true);
        return;
      }
      items.push({ productId: draft.productId, quantity: qty, suggestedResalePrice: resale });
    }

    const payload: CmsPackage = {
      id,
      name: form.name.trim(),
      price,
      tagline: form.tagline.trim() || 'Paquete',
      description: form.description.trim() || 'Paquete de accesorios para emprender.',
      ...(form.img.trim() ? { img: form.img.trim() } : {}),
      cta: form.cta,
      recommended: form.recommended,
      items,
      active: form.active,
      archived: false,
      updatedAt: form.updatedAt
    };

    setSaving(true);
    try {
      const publication = await onSave(payload, form.isNew);
      setForm(null);
      onNotify(publication === 'pending'
        ? 'Paquete guardado. Publicación pendiente.'
        : form.isNew ? 'Paquete creado correctamente.' : 'Paquete actualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo guardar el paquete.', true);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(pkg: CmsPackage) {
    try {
      const publication = await onSave({ ...pkg, active: !pkg.active }, false);
      onNotify(publication === 'pending'
        ? 'Disponibilidad actualizada. Publicación pendiente.'
        : !pkg.active ? `Paquete "${pkg.name}" activado.` : `Paquete "${pkg.name}" desactivado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo cambiar la disponibilidad.', true);
    }
  }

  async function handleArchive(pkg: CmsPackage) {
    if (!window.confirm(`¿Archivar el paquete "${pkg.name}"? Se ocultará de la tienda y se conservará para pedidos históricos.`)) {
      return;
    }
    try {
      const publication = await onArchive(pkg.id);
      onNotify(publication === 'pending'
        ? 'Paquete archivado. Publicación pendiente.'
        : `Paquete "${pkg.name}" archivado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo archivar el paquete.', true);
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="cms-packages-heading">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 id="cms-packages-heading" className="text-2xl font-bold tracking-tight text-[#131411]">
            Paquetes Emprendedores
          </h2>
          <p className="text-sm text-[#656863]">
            {activeCount} / {MAX_ACTIVE_PACKAGES} activos en tienda · {archivedPackages.length} archivados
          </p>
        </div>
        <button
          type="button"
          onClick={() => setForm(emptyForm(products))}
          disabled={!activeProducts.length}
          data-testid="new-package-btn"
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Nuevo paquete
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setView('current')}
            aria-pressed={view === 'current'}
            className={`h-9 px-4 rounded-full text-xs font-semibold border cursor-pointer ${
              view === 'current'
                ? 'bg-[#131411] text-white border-[#131411]'
                : 'bg-white text-[#131411] border-[#e5e6e3]'
            }`}
          >
            Vigentes ({currentPackages.length})
          </button>
          <button
            type="button"
            onClick={() => setView('archived')}
            aria-pressed={view === 'archived'}
            className={`h-9 px-4 rounded-full text-xs font-semibold border cursor-pointer ${
              view === 'archived'
                ? 'bg-[#131411] text-white border-[#131411]'
                : 'bg-white text-[#131411] border-[#e5e6e3]'
            }`}
          >
            Archivados ({archivedPackages.length})
          </button>
        </div>

        <label className="relative sm:w-80">
          <Search className="w-4 h-4 text-[#656863] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar paquete por nombre o ID..."
            aria-label="Buscar paquetes en CMS"
            className="w-full h-9 pl-10 pr-3.5 rounded-full bg-white border border-[#e5e6e3] text-sm"
          />
        </label>
      </div>

      {!filtered.length ? (
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-8 text-center text-sm text-[#656863]">
          {view === 'archived'
            ? 'No hay paquetes archivados.'
            : 'Aún no hay paquetes creados en Firestore. Crea el primero desde "Nuevo paquete".'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map(pkg => {
            const summary = packageMarginSummary(pkg, productsById);
            return (
              <article
                key={pkg.id}
                data-testid={`cms-package-${pkg.id}`}
                className="bg-white border border-[#e5e6e3] rounded-3xl p-5 flex flex-col gap-4"
              >
                <div className="flex items-start gap-3.5">
                  {pkg.img && (
                    <div className="w-16 h-16 rounded-2xl bg-[#f5f5f5] grid place-items-center overflow-hidden shrink-0">
                      <img
                        src={resolveImage(pkg.img)}
                        alt={pkg.name}
                        className="w-12 h-12 object-contain mix-blend-multiply"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#f5f5f5] text-[#656863]">
                        {pkg.tagline}
                      </span>
                      {pkg.recommended && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#bdfa39] text-[#131411]">
                          <Sparkles className="w-3 h-3" />
                          Recomendado
                        </span>
                      )}
                      {pkg.archived ? (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-700">
                          Archivado
                        </span>
                      ) : pkg.active ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                          <Eye className="w-3 h-3" />
                          Activo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-700">
                          <EyeOff className="w-3 h-3" />
                          Inactivo
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-bold text-lg text-[#131411] truncate">{pkg.name}</h3>
                      <strong className="text-lg font-extrabold text-[#131411]">{money(pkg.price)}</strong>
                    </div>
                    <p className="text-xs font-mono text-[#656863]">ID: {pkg.id}</p>
                  </div>
                </div>

                <p className="text-xs text-[#656863]">{pkg.description}</p>

                {pkg.items.length > 0 ? (
                  <ul className="text-xs bg-[#f5f5f5] rounded-2xl p-3 space-y-1.5">
                    {pkg.items.map(item => {
                      const prod = productsById.get(item.productId);
                      return (
                        <li key={item.productId} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            <strong>{item.quantity} ×</strong> {prod?.name ?? item.productId}
                          </span>
                          <span className="text-[#656863] shrink-0">
                            Reventa {money(item.suggestedResalePrice)}
                            {prod && resolveProductCost(prod) !== undefined
                              ? ` · Costo ${money(resolveProductCost(prod)!)}`
                              : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-xs text-[#656863] bg-[#f5f5f5] rounded-2xl p-3">
                    Paquete de cotización abierta (sin componentes fijos).
                  </p>
                )}

                <div
                  data-testid={`cms-package-margin-${pkg.id}`}
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-2xl bg-[#fafbf9] border border-[#e5e6e3] text-xs"
                >
                  <div>
                    <span className="text-[#656863] block">Costo interno</span>
                    <strong className="text-[#131411]">
                      {money(summary.totalCost)}
                      {summary.missingCostCount > 0 ? ` (+${summary.missingCostCount} sin costo)` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#656863] block">Margen privado</span>
                    <PrivateMargin summary={summary} />
                  </div>
                  <div>
                    <span className="text-[#656863] block">Reventa total</span>
                    <strong className="text-[#131411]">{money(summary.resaleTotal)}</strong>
                  </div>
                  <div>
                    <span className="text-[#656863] block">Armables hoy</span>
                    <strong className={summary.availableBundles === 0 ? 'text-red-700' : 'text-[#131411]'}>
                      {summary.availableBundles === null ? 'Libre' : summary.availableBundles}
                    </strong>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#e5e6e3]">
                  {!pkg.archived && (
                    <button
                      type="button"
                      onClick={() => void toggleActive(pkg)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f5f5f5] hover:bg-[#e5e6e3] text-xs font-semibold cursor-pointer"
                    >
                      <PackageCheck className="w-3.5 h-3.5" />
                      {pkg.active ? 'Desactivar' : 'Activar'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setForm(toFormState(pkg, true))}
                    aria-label={`Duplicar ${pkg.name}`}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f5f5f5] hover:bg-[#e5e6e3] text-xs font-semibold cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Duplicar
                  </button>
                  {!pkg.archived && (
                    <>
                      <button
                        type="button"
                        onClick={() => setForm(toFormState(pkg, false))}
                        aria-label={`Editar ${pkg.name}`}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f5f5f5] hover:bg-[#e5e6e3] text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleArchive(pkg)}
                        aria-label={`Archivar ${pkg.name}`}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f5f5f5] hover:bg-red-100 hover:text-red-700 text-xs font-semibold cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archivar
                      </button>
                    </>
                  )}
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
            aria-labelledby="package-modal-title"
            className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto bg-white rounded-3xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="package-modal-title" className="text-xl font-bold text-[#131411]">
                {form.isNew ? 'Nuevo paquete emprendedor' : `Editar paquete: ${form.name}`}
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => setForm(null)}
                aria-label="Cerrar formulario"
                className="w-9 h-9 rounded-full bg-[#f5f5f5] grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Nombre comercial *</span>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={form.name}
                    onChange={e => {
                      const name = e.target.value;
                      setForm(prev => prev ? {
                        ...prev,
                        name,
                        ...(prev.isNew && !prev.id.endsWith('-copia') ? { id: slugify(name) } : {})
                      } : null);
                    }}
                    placeholder="Emprendedor"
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
                  <span className="text-xs font-semibold text-[#131411]">Precio comercial del paquete (USD) *</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.priceDollars}
                    onChange={e => setForm(prev => prev ? { ...prev, priceDollars: e.target.value } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Subtítulo / Gancho *</span>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={form.tagline}
                    onChange={e => setForm(prev => prev ? { ...prev, tagline: e.target.value } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#131411]">Descripción pública *</span>
                <textarea
                  required
                  rows={2}
                  maxLength={300}
                  value={form.description}
                  onChange={e => setForm(prev => prev ? { ...prev, description: e.target.value } : null)}
                  className="w-full p-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                />
              </label>

              <ImageField
                value={form.img}
                onChange={img => setForm(prev => prev ? { ...prev, img } : null)}
                suggestedName={form.id || form.name}
                required={false}
                onBusy={setUploading}
                onNotify={onNotify}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#131411]">Acción en la tarjeta</span>
                  <select
                    value={form.cta}
                    onChange={e => setForm(prev => prev ? { ...prev, cta: e.target.value as 'contenido' | 'cotizar' } : null)}
                    className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                  >
                    <option value="contenido">Ver contenido (paquete fijo)</option>
                    <option value="cotizar">Cotizar por WhatsApp (personalizado)</option>
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-4 pt-4">
                  <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.active}
                      onChange={e => setForm(prev => prev ? { ...prev, active: e.target.checked } : null)}
                      className="w-4 h-4 accent-[#131411]"
                    />
                    Disponible en tienda
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.recommended}
                      onChange={e => setForm(prev => prev ? { ...prev, recommended: e.target.checked } : null)}
                      className="w-4 h-4 accent-[#131411]"
                    />
                    Marcar como recomendado
                  </label>
                </div>
              </div>

              <div className="space-y-2.5 p-4 rounded-2xl bg-[#fafbf9] border border-[#e5e6e3]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#131411]">Componentes del paquete ({form.items.length}/6)</h4>
                    <p className="text-xs text-[#656863]">
                      Define productos, cantidades y reventa para el cálculo interno. La calculadora pública usa el precio de tienda. El inventario se descuenta de estos productos.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={form.items.length >= 6}
                    onClick={addComponent}
                    className="h-8 px-3.5 rounded-full bg-[#131411] text-white text-xs font-semibold cursor-pointer disabled:opacity-40 shrink-0"
                  >
                    + Producto
                  </button>
                </div>

                {form.items.map((item, idx) => (
                  <div key={`${item.productId}-${idx}`} className="grid grid-cols-1 sm:grid-cols-[1fr_84px_110px_auto] gap-2 items-center">
                    <select
                      value={item.productId}
                      aria-label={`Componente ${idx + 1}`}
                      onChange={e => updateComponent(idx, { productId: e.target.value })}
                      className="h-10 px-3 rounded-xl bg-white border border-[#e5e6e3] text-sm min-w-0"
                    >
                      {activeProducts.map(prod => (
                        <option key={prod.id} value={prod.id}>
                          {prod.name} (Stock: {prod.stock})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      aria-label={`Cantidad componente ${idx + 1}`}
                      value={item.quantity}
                      onChange={e => updateComponent(idx, { quantity: Number(e.target.value) })}
                      className="h-10 px-2.5 rounded-xl bg-white border border-[#e5e6e3] text-sm text-center"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      aria-label={`Reventa sugerida componente ${idx + 1}`}
                      value={item.suggestedResaleDollars}
                      onChange={e => updateComponent(idx, { suggestedResaleDollars: e.target.value })}
                      className="h-10 px-2.5 rounded-xl bg-white border border-[#e5e6e3] text-sm text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setForm(prev => prev ? { ...prev, items: prev.items.filter((_, i) => i !== idx) } : null)}
                      aria-label={`Quitar componente ${idx + 1}`}
                      className="w-9 h-10 rounded-xl bg-white border border-[#e5e6e3] grid place-items-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {modalPreview && (
                <div
                  data-testid="package-modal-margin"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-[#f5f5f5] text-xs"
                >
                  <div>
                    <span className="text-[#656863] block">Costo interno (privado)</span>
                    <strong className="text-sm text-[#131411]">
                      {money(modalPreview.totalCost)}
                      {modalPreview.missingCostCount > 0 ? ` (+${modalPreview.missingCostCount} sin costo)` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#656863] block">Margen privado</span>
                    <PrivateMargin summary={modalPreview} />
                  </div>
                  <div>
                    <span className="text-[#656863] block">Reventa sugerida</span>
                    <strong className="text-sm text-[#131411]">{money(modalPreview.resaleTotal)}</strong>
                  </div>
                  <div>
                    <span className="text-[#656863] block">Armables con stock</span>
                    <strong className="text-sm text-[#131411]">
                      {modalPreview.availableBundles === null ? 'Libre' : modalPreview.availableBundles}
                    </strong>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving || uploading}
                  onClick={() => setForm(null)}
                  className="h-10 px-5 rounded-full border border-[#e5e6e3] text-sm font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="h-10 px-6 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Guardando...' : 'Guardar paquete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
