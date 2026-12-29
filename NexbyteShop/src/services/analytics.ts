import './firebase';
import { useShop } from '../stores/shop';
import type { CartLine } from '../types/shop';
import { categoryName, dollars, sanitizeSearch, total } from '../utils/shop';

type ShopEvent = 'view_item' | 'add_to_wishlist' | 'add_to_cart' | 'remove_from_cart' | 'begin_checkout';

export function trackItems(event: ShopEvent, lines: CartLine[]) {
  window.nexbyteFirebase?.trackEvent(event, {
    currency: 'USD',
    value: dollars(total(lines)),
    items: lines.map(({ product, quantity, package: pkg }) => ({
      item_id: product.id,
      item_name: product.name,
      item_category: pkg ? 'Paquetes Emprendedores' : categoryName(useShop.getState().catalog.categories, product.category),
      price: dollars(product.price),
      quantity
    }))
  });
}

export function trackSearch(term: string) {
  const value = sanitizeSearch(term);
  if (value) window.nexbyteFirebase?.trackEvent('search', { search_term: value });
}
