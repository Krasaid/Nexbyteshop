import { ProductImage } from './ProductImage';
import { Box, Cable, ChevronDown, Headphones, Heart, LayoutGrid, Plus, Plug, Search, SlidersHorizontal, Speaker } from 'lucide-react';
import { trackItems } from '../services/analytics';
import { useShop } from '../stores/shop';
import type { AddProduct, Category, Product } from '../types/shop';
import { matches, money, normalize } from '../utils/shop';

const all: Category = { id: 0, name: 'Todos', icon: 'grid' };
const icons = { grid: LayoutGrid, headphones: Headphones, cable: Cable, plug: Plug, speaker: Speaker, box: Box };
const orders = { default: 'Destacados', low: 'Menor precio', high: 'Mayor precio', az: 'Nombre A-Z' };

export interface Filters {
  category: number;
  order: keyof typeof orders;
  favOnly: boolean;
  query: string;
}

interface CatalogProps {
  filters: Filters;
  setFilters: (value: Filters) => void;
  reset: () => void;
  onView: (product: Product) => void;
  onAdd: AddProduct;
}

function ProductCard({ product, liked, onAdd, onView }: Pick<CatalogProps, 'onAdd' | 'onView'> & {
  product: Product; liked: boolean;
}) {
  const toggle = useShop(state => state.toggle);
  const { id, name, badge, price } = product;
  function like() {
    toggle(id);
    if (!liked) trackItems('add_to_wishlist', [{ product, quantity: 1 }]);
  }

  return <article className="relative flex flex-col">
    <button className="product w-full text-left" data-detail={id} aria-label={'Ver ' + name} onClick={() => onView(product)}>
      <span className="picture">
        {badge && <span className="badge">{badge}</span>}
        <ProductImage alt="" loading="lazy" product={product} />
      </span>
      <span className="productName">{name.replaceAll('USB-', 'USB‑')}</span>
    </button>
    <button className="like" data-like={id} aria-label={'Favorito, ' + name} aria-pressed={liked} onClick={like}><Heart /></button>
    <div className="buy">
      <strong>{money(price)}</strong>
      {product.available ? <button data-add={id} className="add" aria-label={'Agregar ' + name + ' al carrito'} title="Agregar al carrito" onClick={() => onAdd(product)}><Plus /></button> : <span className="soldOut">Agotado</span>}
    </div>
  </article>;
}

export function Catalog({ filters, setFilters, reset, onView, onAdd }: CatalogProps) {
  const { category, order, favOnly } = filters;
  const query = normalize(filters.query);
  const { products, categories } = useShop(state => state.catalog);
  const favorites = useShop(state => state.favorites);
  const list = products.filter(p =>
    (!category || p.category === category) && (!favOnly || favorites.includes(p.id)) && matches(p, query, categories));
  if (order === 'low') list.sort((a, b) => a.price - b.price);
  if (order === 'high') list.sort((a, b) => b.price - a.price);
  if (order === 'az') list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const noFavorites = favOnly && !products.some(p => favorites.includes(p.id));

  return <section id="catalog" aria-labelledby="catalogTitle">
    <div className="sectionHead">
      <h2 id="catalogTitle">{favOnly ? 'Mis favoritos' : query ? 'Resultados' : 'Nuestros productos'}</h2>
      <label className="sort">
        <SlidersHorizontal /><span id="sortLabel">{order === 'default' ? 'Ordenar por' : orders[order]}</span><ChevronDown />
        <select id="order" aria-label="Ordenar productos" value={order}
          onChange={e => setFilters({ ...filters, order: e.target.value as Filters['order'] })}>
          {Object.entries(orders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
    </div>
    <div id="categories" aria-label="Categorías">
      {[all, ...categories].map(({ name: label, icon: symbol, id: i }) => {
        const Icon = icons[symbol];
        return <button key={i} data-category={i} aria-pressed={category === i} onClick={e => {
          setFilters({ ...filters, category: i });
          const button = e.currentTarget;
          button.focus({ preventScroll: true });
          if (button.parentElement!.scrollWidth > button.parentElement!.clientWidth) {
            button.scrollIntoView({ inline: 'nearest', block: 'nearest' });
          }
        }}><Icon />{label}</button>;
      })}
    </div>
    <div id="results" role="status" hidden={!query && !favOnly && !category}>
      <span>{list.length}{list.length === 1 ? ' producto' : ' productos'}</span>
      <button data-reset onClick={reset}>Ver todo el catálogo</button>
    </div>
    <div id="grid">
      {list.map(product => <ProductCard key={product.id} product={product} liked={favorites.includes(product.id)} onAdd={onAdd} onView={onView} />)}
      {!list.length && <div className="empty">
        {favOnly ? <Heart /> : <Search />}
        <h3>{!products.length ? 'Catálogo vacío' : noFavorites ? 'Aún no tienes favoritos' : 'Sin resultados'}</h3>
        <p>{!products.length ? 'Pronto tendremos más productos.' : noFavorites ? 'Usa el corazón para guardar los productos que te gusten.' : 'Prueba otra búsqueda o cambia de categoría.'}</p>
      </div>}
    </div>
  </section>;
}
