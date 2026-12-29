import { create } from 'zustand';
import type { Cart, CatalogData } from '../types/shop';
import {
  CART_STORAGE_KEY,
  FAVORITES_STORAGE_KEY,
  PACKAGE_CART_PREFIX,
  packageCartId,
  parseStoredCart,
  parseStoredFavorites,
  storedCart,
  storedFavorites
} from '../data/schema';

export type CatalogStatus = 'loading' | 'ready' | 'empty' | 'error';

interface Shop {
  catalog: CatalogData;
  status: CatalogStatus;
  cart: Cart;
  favorites: string[];
  setCatalog: (catalog: CatalogData) => void;
  failCatalog: () => void;
  restore: () => void;
  change: (id: string, quantity: number) => void;
  toggle: (id: string) => void;
}

const emptyCatalog: CatalogData = { version: 1, categories: [], products: [], featured: [], packages: [] };

// Mantener el formato anterior y permitir compras con almacenamiento bloqueado.
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // El estado de la sesión sigue disponible en memoria.
  }
}

function keepKnown(catalog: CatalogData, cart: Cart, favorites: string[]) {
  const known = new Set([
    ...catalog.products.map(product => product.id),
    ...catalog.packages.map(pkg => packageCartId(pkg.id))
  ]);
  const productIds = new Set(catalog.products.map(product => product.id));
  const nextCart: Cart = {};
  for (const [id, quantity] of Object.entries(cart)) if (known.has(id)) nextCart[id] = quantity;
  return { cart: nextCart, favorites: favorites.filter(id => productIds.has(id)) };
}

export const useShop = create<Shop>(set => ({
  catalog: emptyCatalog,
  status: 'loading',
  cart: {},
  favorites: [],
  setCatalog(catalog) {
    set(state => {
      if (!catalog.products.length) return { catalog, status: 'empty' };
      const { cart, favorites } = keepKnown(catalog, state.cart, state.favorites);
      if (JSON.stringify(cart) !== JSON.stringify(state.cart)) save(CART_STORAGE_KEY, storedCart(cart));
      if (JSON.stringify(favorites) !== JSON.stringify(state.favorites)) save(FAVORITES_STORAGE_KEY, storedFavorites(favorites));
      return { catalog, status: 'ready', cart, favorites };
    });
  },
  failCatalog() {
    set({ catalog: emptyCatalog, status: 'error' });
  },
  restore() {
    const { items: cart } = parseStoredCart(read(CART_STORAGE_KEY));
    const { items: favorites } = parseStoredFavorites(read(FAVORITES_STORAGE_KEY));
    set(state => {
      if (state.status !== 'ready') return { cart, favorites };
      const kept = keepKnown(state.catalog, cart, favorites);
      save(CART_STORAGE_KEY, storedCart(kept.cart));
      save(FAVORITES_STORAGE_KEY, storedFavorites(kept.favorites));
      return kept;
    });
  },
  change(id, quantity) {
    set(state => {
      const isPackage = id.startsWith(PACKAGE_CART_PREFIX);
      const packageId = isPackage ? id.slice(PACKAGE_CART_PREFIX.length) : '';
      const available = isPackage
        ? state.catalog.packages.some(pkg => pkg.id === packageId && (quantity === 0 || pkg.active))
        : state.catalog.products.some(product => product.id === id && (quantity === 0 || product.available));
      if (!available) return {};
      if (!Number.isSafeInteger(quantity) || quantity < 0) return {};
      const cart = { ...state.cart };
      if (quantity > 0) cart[id] = Math.min(quantity, 99);
      else delete cart[id];
      save(CART_STORAGE_KEY, storedCart(cart));
      return { cart };
    });
  },
  toggle(id) {
    set(state => {
      if (!state.catalog.products.some(product => product.id === id)) return {};
      const favorites = state.favorites.includes(id)
        ? state.favorites.filter(item => item !== id)
        : [...state.favorites, id];
      save(FAVORITES_STORAGE_KEY, storedFavorites(favorites));
      return { favorites };
    });
  }
}));
