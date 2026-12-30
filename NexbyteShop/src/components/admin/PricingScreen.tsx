import { useState, type SyntheticEvent } from 'react';
import { Download, Search } from 'lucide-react';
import type { CmsProduct } from '../../types/shop';
import { dollars, money, normalize, resolveImage } from '../../utils/shop';
import { productProfit, parseUnitPrice } from '../../services/cms-logic';
import type { AdminBackend } from './backend';

type Prices = { priceDollars: string; costDollars: string };

export function priceFields(product: CmsProduct): Prices {
  return {
    priceDollars: dollars(product.price).toFixed(2),
    costDollars: product.cost === undefined ? '' : dollars(product.cost).toFixed(2)
  };
}

export function PriceFields({ values, onChange }: {
  values: Prices;
  onChange: (patch: Partial<Prices>) => void;
}) {
  const price = parseUnitPrice(values.priceDollars);
  const cost = parseUnitPrice(values.costDollars);
  const result = price !== undefined && cost !== undefined ? productProfit(price, cost) : null;
  const color = !result || result.profit === 0 ? 'text-[#656863]'
    : result.profit < 0 ? 'text-red-700' : 'text-emerald-700';
  const inputStyle = 'w-full min-w-0 h-10 px-3 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm tabular-nums';
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end text-xs font-semibold">
      <label className="space-y-1">
        <span>Compra (USD)</span>
        <input type="number" inputMode="decimal" step="0.01" min="0" max="9999999.99"
          placeholder="Pendiente" value={values.costDollars} className={inputStyle}
          onChange={e => onChange({ costDollars: e.target.value })} />
      </label>
      <label className="space-y-1">
        <span>Venta (USD) *</span>
        <input type="number" inputMode="decimal" step="0.01" min="0" max="9999999.99" required
          value={values.priceDollars} className={inputStyle}
          onChange={e => onChange({ priceDollars: e.target.value })} />
      </label>
      <div aria-live="polite" className="col-span-2 grid grid-cols-2 gap-3 tabular-nums">
        <div>
          <span>Ganancia bruta</span>
          <div className={`mt-1 min-h-10 flex items-center text-base break-all ${color}`}>
            {result ? (result.profit < 0 ? '−' : '') + money(Math.abs(result.profit)) : '—'}
          </div>
        </div>
        <div>
          <span>Margen</span>
          <div className={`mt-1 min-h-10 flex items-center text-base break-all ${color}`}>
            {!result || result.margin === null ? '—' : result.margin.toFixed(2) + ' %'}
          </div>
        </div>
      </div>
    </div>
  );
}

type PricingProps = {
  products: CmsProduct[];
  onSave: AdminBackend['saveProduct'];
  onNotify: (message: string, isError?: boolean) => void;
};

function PriceRow({ product, onSave, onNotify }: Omit<PricingProps, 'products'> & { product: CmsProduct }) {
  const [draft, setDraft] = useState<(Prices & { updatedAt: number }) | null>(null);
  const [saving, setSaving] = useState(false);
  const values = draft ?? priceFields(product);
  const price = parseUnitPrice(values.priceDollars);
  const cost = parseUnitPrice(values.costDollars);
  const changed = price !== product.price || cost !== product.cost;
  const stale = draft && draft.updatedAt !== product.updatedAt && !saving;

  async function save(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving || stale || !changed) return;
    if (price === undefined || (values.costDollars && cost === undefined)) {
      onNotify('Ingresa precios válidos con hasta dos decimales.', true);
      return;
    }
    const next = { ...product, price };
    if (cost === undefined) delete next.cost;
    else next.cost = cost;
    setSaving(true);
    try {
      const status = await onSave(next);
      setDraft(null);
      onNotify(status === 'pending' ? 'Precios guardados. Publicación pendiente.' : 'Precios guardados.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudieron guardar los precios.', true);
    } finally {
      setSaving(false);
    }
  }

  return <form aria-label={product.name} onSubmit={save}
    className="bg-white rounded-2xl border border-[#e5e6e3] p-4 grid lg:grid-cols-[minmax(0,1fr)_2fr_8rem] gap-4 items-center">
    <div className="flex items-center gap-3 min-w-0">
      <img loading="lazy" className="w-12 h-12 rounded-xl object-contain bg-[#f5f5f5]" src={resolveImage(product.img)} alt="" />
      <div className="min-w-0">
        <h3 className="text-sm font-semibold break-words">{product.name}</h3>
        <p className="text-xs text-[#656863] break-all">{product.id}{!product.active && ' · Oculto'}</p>
      </div>
    </div>
    <fieldset disabled={saving} className="min-w-0">
      <PriceFields values={values} onChange={patch => setDraft({ updatedAt: product.updatedAt, ...values, ...patch })} />
      {stale && <p role="alert" className="text-sm text-red-700">El producto cambió. Descarta la edición y revisa los precios actuales.</p>}
    </fieldset>
    <div className="flex lg:flex-col items-center gap-2">
      <button type="submit" disabled={!changed || saving || !!stale}
        className="h-10 w-full px-4 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default">
        {saving ? 'Guardando…' : 'Guardar'}
      </button>
      {draft && !saving && <button type="button" onClick={() => setDraft(null)}
        className="text-sm underline cursor-pointer">Descartar</button>}
    </div>
  </form>;
}

function downloadPrices(products: Set<CmsProduct>) {
  const rows = ['Nombre,Precio de compra (USD),Precio de venta (USD)'];
  for (const product of products) {
    const { costDollars, priceDollars } = priceFields(product);
    // Evita que Excel interprete el nombre como una fórmula.
    const name = product.name.replace(/^[\s\u0000-\u001f]*[=+@-]/, "'$&").replaceAll('"', '""');
    rows.push(`"${name}",${costDollars},${priceDollars}`);
  }
  const file = new Blob(['\uFEFF', rows.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `NexbyteShop-precios-${new Date().toLocaleDateString('sv-SE', { timeZone: 'America/El_Salvador' })}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function PricingScreen({ products, onSave, onNotify }: PricingProps) {
  const [search, setSearch] = useState('');
  const query = normalize(search);
  const matches = new Set(products.filter(p => normalize(p.name + ' ' + p.id).includes(query)));
  return <section className="space-y-4" aria-labelledby="pricing-heading">
    <div>
      <h2 id="pricing-heading" className="text-2xl font-bold tracking-tight">Precios y ganancias</h2>
      <p className="text-sm text-[#656863]">La ganancia bruta por unidad es la venta menos la compra, antes de otros gastos. El margen se calcula sobre la venta.</p>
      <p className="text-sm font-medium mt-1">Solo el precio de venta se muestra en la tienda. Guarda los cambios de cada producto.</p>
    </div>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <label className="relative block flex-1 max-w-lg">
        <Search className="w-4 h-4 text-[#656863] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por nombre o ID" aria-label="Buscar producto por nombre o ID"
          className="w-full h-10 pl-10 pr-3 rounded-full bg-white border border-[#e5e6e3] text-sm" />
      </label>
      <button type="button" disabled={!matches.size} onClick={() => downloadPrices(matches)}
        className="inline-flex items-center justify-center gap-2 rounded-full bg-[#131411] text-white h-10 px-5 text-sm font-semibold cursor-pointer disabled:opacity-40">
        <Download className="w-4 h-4" aria-hidden="true" />Exportar CSV ({matches.size})
      </button>
    </div>
    <p className="text-xs text-[#656863]">El CSV incluye los precios guardados de los productos que aparecen en la lista. Los costos pendientes quedan en blanco.</p>
    {!matches.size && <p>No hay productos que mostrar.</p>}
    {products.map(product => <div key={product.id} hidden={!matches.has(product)}>
      <PriceRow product={product} onSave={onSave} onNotify={onNotify} />
    </div>)}
  </section>;
}
