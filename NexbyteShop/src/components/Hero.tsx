import { ProductImage } from './ProductImage';
import { useState } from 'react';
import { AudioLines, ChevronLeft, ChevronRight } from 'lucide-react';
import { useShop } from '../stores/shop';
import type { Product } from '../types/shop';
import { money } from '../utils/shop';

const waves = Array.from({ length: 35 }, (_, i) =>
  <path key={i} d={`M0 ${412+i*3} C210 ${395-i*6} 230 ${70+i*10} 501 ${169+i*5} S740 ${290-i*8} 930 ${29-i*4}`} />
);

export function Hero({ hidden, onView }: { hidden: boolean; onView: (p: Product) => void }) {
  const { products, featured } = useShop(state => state.catalog);
  const [active, setActive] = useState<string>();
  if (!featured.length) return null;
  const lookup = (id: string) => products.find(p => p.id === id)!;
  const slide = Math.max(0, featured.findIndex(item => item.id === active));
  const { id, tag, title, subtitle } = featured[slide];
  const product = lookup(id);
  const view = () => onView(product);
  const move = (step: number) => setActive(featured[(slide + step + featured.length) % featured.length].id);

  return <section className="hero" id="hero" data-slide={slide} hidden={hidden}
    aria-label="Productos destacados" aria-roledescription="carrusel">
    <svg id="waves" aria-hidden="true" viewBox="0 0 900 410" preserveAspectRatio="none">{waves}</svg>
    <div className="copy" aria-live="polite">
      <div className="eyebrow"><AudioLines /><span id="tagline">{tag}</span></div>
      <h2 id="headline">{title}</h2>
      <p id="subline">{subtitle}</p>
      <div className="offer">
        <button className="pill" id="see" onClick={view}>Ver producto</button>
        <strong id="heroPrice">{money(product.price)}</strong>
      </div>
    </div>
    <button className="feature" id="feature" aria-label={'Ver ' + product.name} onClick={view}>
      <ProductImage className="block size-full object-contain" alt="" id="heroImg" product={product} fetchPriority="high" />
    </button>
    <div hidden={featured.length === 1} id="dots" aria-label="Elegir destacado">
      {featured.map(({ id: item }, i) => <button key={item} aria-label={'Mostrar ' + lookup(item).name}
        aria-pressed={i === slide} data-slide={i} onClick={() => setActive(item)} />)}
    </div>
    <div hidden={featured.length === 1} className="pager">
      <button id="prev" aria-label="Destacado anterior" onClick={() => move(-1)}><ChevronLeft /></button>
      <button id="next" aria-label="Destacado siguiente" onClick={() => move(1)}><ChevronRight /></button>
    </div>
  </section>;
}
