import { useRef } from 'react';
import { Heart, Search, ShoppingCart, X } from 'lucide-react';
import { trackSearch } from '../services/analytics';
import { useShop } from '../stores/shop';
import { contact } from '../utils/shop';
import { WhatsApp } from './WhatsApp';

interface HeaderProps {
  query: string;
  search: (term: string) => void;
  favOnly: boolean;
  toggleFavorites: () => void;
  showCart: () => void;
  count: number;
}

export function Header({ query, search, favOnly, toggleFavorites, showCart, count }: HeaderProps) {
  const input = useRef<HTMLInputElement>(null);
  const ready = useShop(state => state.status === 'ready');
  const hasFavorites = useShop(state => state.catalog.products.some(p => state.favorites.includes(p.id)));
  return <header className="sticky top-0 z-5 bg-white [border-bottom:1px_solid_#eee]">
    <div className="wrap top">
      <a className="brand" href="./"><img src="/logo.svg" alt="" width="39" height="39" />NexbyteShop</a>
      <form role="search" className="search" id="search" onSubmit={e => {
        e.preventDefault();
        input.current?.blur();
        document.getElementById('catalog')?.scrollIntoView();
        trackSearch(query.trim());
      }}>
        <Search />
        <input type="search" aria-label="Buscar productos" id="query" placeholder="Buscar productos..."
          autoComplete="off" maxLength={100} value={query} ref={input} onChange={e => search(e.target.value)} />
        <button type="button" id="clear" aria-label="Borrar búsqueda" hidden={!query}
          onClick={() => { search(''); input.current?.focus(); }}><X /></button>
      </form>
      <div className="links">
        <a className="contact" aria-label="Contacto por WhatsApp" data-contact href={contact} target="_blank" rel="noopener noreferrer">
          <WhatsApp /><span>Contacto</span>
        </a>
        <button className="headFav" aria-label="Mis favoritos" title="Mis favoritos" id="favorites" aria-pressed={favOnly} onClick={toggleFavorites}>
          <Heart /><span hidden={!hasFavorites} id="pin" />
        </button>
        <button className="cart pill" id="cart" disabled={!ready} aria-label={`Mi carrito, ${count} artículos`} onClick={showCart}>
          <ShoppingCart /><span>Carrito</span><b id="count">{count}</b>
        </button>
        <a className="nav-item" href="/emprendedores/" aria-label="Sección Emprendedores">
          Emprendedores
        </a>
      </div>
    </div>
  </header>;
}
