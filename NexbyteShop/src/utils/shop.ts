import { storeInfo } from '../data/catalogo.ts';
import { imageBase, packageCartId, uploadOrigin, isAllowedImageRef, R2_PUBLIC_ORIGIN } from '../data/schema.ts';
import type { Cart, CartLine, Category, Product, PublicPackage } from '../types/shop.ts';

export { R2_PUBLIC_ORIGIN as R2_PUBLIC_URL };

export function categoryName(categories: Category[], id: number) {
  return categories.find(category => category.id === id)?.name ?? 'Sin categoría';
}

export function resolveImage(img: string) {
  if (!isAllowedImageRef(img)) return '/img/product-0.webp';
  const value = img.trim();
  if (value.startsWith('https://') || value.startsWith('/')) return value;
  if (value.startsWith('r2:')) {
    return `${imageBase || uploadOrigin || R2_PUBLIC_ORIGIN}/${value.slice(3)}`;
  }
  return imageBase ? `${imageBase}/img/${value}.webp` : `/img/${value}.webp`;
}

export const photo = (product: Pick<Product, 'img'>): string => resolveImage(product.img);
export const CENTS_PER_DOLLAR = 100;
export const dollars = (cents: number) => cents / CENTS_PER_DOLLAR;
export const money = (cents: number) => '$' + dollars(cents).toFixed(2);
export const chat = (message: string) => 'https://wa.me/' + storeInfo.phone + '?text=' + encodeURIComponent(message);
export const contact = chat('¡Hola, NexbyteShop! Me gustaría consultar sobre sus productos.');

// Vista de producto para mostrar un paquete en el carrito con su precio comercial.
// Los componentes solo se usan para descontar inventario al confirmar el pedido.
export function packageProduct(pkg: PublicPackage): Product {
  return {
    id: packageCartId(pkg.id),
    name: 'Paquete ' + pkg.name,
    category: 0,
    price: pkg.price,
    img: pkg.img ?? 'product-0',
    desc: pkg.description,
    available: pkg.active
  };
}

export function cartDemand(lines: CartLine[]): Map<string, number> {
  const demand = new Map<string, number>();
  for (const line of lines) {
    if (line.package) {
      for (const item of line.package.items) {
        demand.set(item.productId, (demand.get(item.productId) ?? 0) + item.quantity * line.quantity);
      }
    } else {
      demand.set(line.product.id, (demand.get(line.product.id) ?? 0) + line.quantity);
    }
  }
  return demand;
}

export function cartLines(cart: Cart, products: Product[], packages: PublicPackage[] = []): CartLine[] {
  const byId = new Map(products.map(p => [p.id, p]));
  const byPackageId = new Map(packages.map(pkg => [packageCartId(pkg.id), pkg]));
  const lines = Object.entries(cart).flatMap(([id, quantity]): CartLine[] => {
    const pkg = byPackageId.get(id);
    if (pkg) return [{ product: packageProduct(pkg), quantity, package: pkg }];
    const product = byId.get(id);
    return product ? [{ product, quantity }] : [];
  });
  return lines.map(line => {
    if (!line.package) return line;
    const available = line.package.active
      && line.package.items.every(item => byId.get(item.productId)?.available === true);
    return available ? line : { ...line, product: { ...line.product, available: false } };
  });
}

export const total = (lines: CartLine[]) =>
  lines.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0);

export const MAX_SEARCH_TERM = 80;
const SEARCH_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const SEARCH_PHONE = /\+?\d[\d\s().-]{5,}\d/g;

// No envía correos, teléfonos ni términos largos a Analytics.
export function sanitizeSearch(term: string) {
  return term
    .normalize('NFKC')
    .replace(SEARCH_EMAIL, ' ')
    .replace(SEARCH_PHONE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEARCH_TERM)
    .trim();
}

export const MAX_QUOTE_LENGTH = 1200;

export function quoteMessage(lines: CartLine[]) {
  const header = '¡Hola, NexbyteShop! Quisiera cotizar estos productos:';
  const footer = [
    'Total estimado: ' + money(total(lines)),
    '¿Me confirman disponibilidad, precio final y opciones de entrega?'
  ].join('\n');
  const render = (compact: boolean) => [
    header, '',
    ...lines.map(({ product, quantity }) => {
      const detail = compact ? '' : product.name + ' (' + money(product.price) + ' c/u) ';
      return `• ${quantity} × ${detail}#${product.id} = ${money(quantity * product.price)}`;
    }),
    '', footer
  ].join('\n');
  const full = render(false);
  return full.length <= MAX_QUOTE_LENGTH ? full : render(true);
}

export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function matches(product: Product, query: string, categories: Category[]) {
  if (!query) return true;
  const text = normalize([product.name, categoryName(categories, product.category), product.desc].join(' '));
  return query.split(' ').every(word => text.includes(word) || text.replaceAll(' ', '').includes(word));
}

export function slugify(value: string) {
  return normalize(value).replace(/\s+/g, '-').slice(0, 60);
}
