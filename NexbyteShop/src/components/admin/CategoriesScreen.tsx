import { useState, type SyntheticEvent } from 'react';
import {
  Box,
  Cable,
  Edit3,
  Headphones,
  LayoutGrid,
  Plug,
  Plus,
  Speaker,
  Trash2,
  X
} from 'lucide-react';
import { CATEGORY_ICONS } from '../../data/schema';
import type { Category, CmsCategory, CmsProduct } from '../../types/shop';

const ICON_COMPONENTS: Record<Category['icon'], typeof LayoutGrid> = {
  grid: LayoutGrid,
  headphones: Headphones,
  cable: Cable,
  plug: Plug,
  speaker: Speaker,
  box: Box
};

const ICON_LABELS: Record<Category['icon'], string> = {
  grid: 'Cuadrícula',
  headphones: 'Audífonos',
  cable: 'Cables',
  plug: 'Cargadores',
  speaker: 'Bocinas',
  box: 'Accesorios'
};

interface CategoriesScreenProps {
  categories: CmsCategory[];
  products: CmsProduct[];
  onSave: (category: CmsCategory, create: boolean) => Promise<'pending' | 'published'>;
  onDelete: (id: number) => Promise<'pending' | 'published'>;
  onNotify: (message: string, isError?: boolean) => void;
}

interface CategoryFormState {
  isNew: boolean;
  updatedAt: number;
  id: number;
  name: string;
  icon: Category['icon'];
  order: number;
}

export function CategoriesScreen({
  categories,
  products,
  onSave,
  onDelete,
  onNotify
}: CategoriesScreenProps) {
  const [form, setForm] = useState<CategoryFormState | null>(null);
  const [saving, setSaving] = useState(false);

  function openCreate() {
    const nextId = categories.reduce((max, c) => Math.max(max, c.id), 0) + 1;
    setForm({
      isNew: true,
      updatedAt: 0,
      id: nextId,
      name: '',
      icon: 'box',
      order: categories.length
    });
  }

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form) return;
    if (!form.name.trim()) {
      onNotify('Ingresa el nombre de la categoría.', true);
      return;
    }

    setSaving(true);
    try {
      const publication = await onSave({
        id: form.id,
        name: form.name.trim(),
        icon: form.icon,
        order: Number(form.order) || 0,
        updatedAt: form.updatedAt
      }, form.isNew);
      setForm(null);
      onNotify(publication === 'pending' ? 'Cambios guardados. Publicación pendiente.' : form.isNew ? 'Categoría creada.' : 'Categoría actualizada.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo guardar la categoría.', true);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(category: CmsCategory) {
    if (!window.confirm(`¿Archivar la categoría "${category.name}"?`)) return;
    try {
      const publication = await onDelete(category.id);
      onNotify(publication === 'pending' ? 'Cambios guardados. Publicación pendiente.' : 'Categoría archivada.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo archivar la categoría.', true);
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="cms-categories-heading">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 id="cms-categories-heading" className="text-2xl font-bold tracking-tight text-[#131411]">
            Categorías
          </h2>
          <p className="text-sm text-[#656863]">
            Organiza las secciones visibles en el catálogo público.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          data-testid="new-category-btn"
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90"
        >
          <Plus className="w-4 h-4" />
          Nueva categoría
        </button>
      </div>

      {!categories.length ? (
        <div className="bg-white border border-[#e5e6e3] rounded-3xl p-8 text-center text-sm text-[#656863]">
          Aún no hay categorías registradas en Firestore.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map(cat => {
            const Icon = ICON_COMPONENTS[cat.icon];
            const count = products.filter(p => p.category === cat.id).length;
            return (
              <article
                key={cat.id}
                data-testid={`cms-category-${cat.id}`}
                className="bg-white border border-[#e5e6e3] rounded-3xl p-5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#f5f5f5] grid place-items-center shrink-0">
                    <Icon className="w-5 h-5 text-[#131411]" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[#131411] truncate">{cat.name}</h3>
                    <p className="text-xs text-[#656863]">
                      ID #{cat.id} · Orden {cat.order} · {count} producto{count === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setForm({ isNew: false, ...cat })}
                    aria-label={`Editar ${cat.name}`}
                    className="w-9 h-9 rounded-full bg-[#f5f5f5] hover:bg-[#e5e6e3] grid place-items-center cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(cat)}
                    aria-label={`Archivar ${cat.name}`}
                    className="w-9 h-9 rounded-full bg-[#f5f5f5] hover:bg-red-100 hover:text-red-700 grid place-items-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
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
            aria-labelledby="category-modal-title"
            className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="category-modal-title" className="text-xl font-bold text-[#131411]">
                {form.isNew ? 'Nueva categoría' : `Editar: ${form.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setForm(null)}
                aria-label="Cerrar formulario"
                className="w-9 h-9 rounded-full bg-[#f5f5f5] grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#131411]">Nombre *</span>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={form.name}
                  onChange={e => setForm(prev => prev ? { ...prev, name: e.target.value } : null)}
                  className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[#131411] block">Ícono</span>
                <div className="grid grid-cols-3 gap-2">
                  {CATEGORY_ICONS.map(iconName => {
                    const Icon = ICON_COMPONENTS[iconName];
                    const selected = form.icon === iconName;
                    return (
                      <button
                        key={iconName}
                        type="button"
                        onClick={() => setForm(prev => prev ? { ...prev, icon: iconName } : null)}
                        className={`h-10 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 cursor-pointer ${
                          selected
                            ? 'bg-[#131411] text-white border-[#131411]'
                            : 'bg-[#f5f5f5] text-[#131411] border-[#e5e6e3]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{ICON_LABELS[iconName]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#131411]">Orden de aparición</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.order}
                  onChange={e => setForm(prev => prev ? { ...prev, order: Number(e.target.value) } : null)}
                  className="w-full h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm"
                />
              </label>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setForm(null)}
                  className="h-10 px-5 rounded-full border border-[#e5e6e3] text-sm font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-6 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Guardando...' : 'Guardar categoría'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
