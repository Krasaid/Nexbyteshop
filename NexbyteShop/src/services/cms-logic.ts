import { catalogSchema } from '../data/schema.ts';
import type {
  CatalogData,
  Category,
  CmsCategory,
  CmsProduct,
  Featured,
  Order,
  OrderItem,
  Product
} from '../types/shop.ts';
import { categoryName, money } from '../utils/shop.ts';

export function featuredTitle(name: string) {
  return name.trim().slice(0, 70).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
}

export function buildStorefrontCatalog(
  categories: CmsCategory[],
  products: CmsProduct[],
  featured: Featured[]
): CatalogData {
  const sortedCategories: Category[] = [...categories]
    .sort((a, b) => a.order - b.order || a.id - b.id)
    .map(({ id, name, icon }) => ({ id, name, icon }));

  const validCategoryIds = new Set(sortedCategories.map(c => c.id));
  const orphans = products.filter(p => !validCategoryIds.has(p.category));
  if (orphans.length) {
    throw new Error('Categoría inexistente o archivada en ' + orphans.map(p => p.id + ' (#' + p.category + ')').join(', '));
  }
  const activeProducts: Product[] = products
    .filter(p => p.active)
    .map(({ id, name, category, price, img, desc, badge, stock }) => ({
      id,
      name,
      category,
      price,
      img,
      desc,
      ...(badge ? { badge } : {}),
      available: stock > 0
    }));

  const activeIds = new Set(activeProducts.map(p => p.id));
  const nextFeatured = featured.filter(slide => activeIds.has(slide.id));

  if (activeProducts.length && !nextFeatured.length) {
    const first = activeProducts[0];
    nextFeatured.push({
      id: first.id,
      tag: 'Destacado',
      title: featuredTitle(first.name),
      subtitle: categoryName(sortedCategories, first.category)
    });
  }

  return catalogSchema.parse({
    version: 1,
    categories: sortedCategories,
    products: activeProducts,
    featured: nextFeatured
  });
}

export function computeOrderTotal(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function computeStockAdjustments(
  productsById: ReadonlyMap<string, Pick<CmsProduct, 'id' | 'name' | 'stock'>>,
  items: OrderItem[],
  direction: 'deduct' | 'restore'
): Map<string, number> {
  const nextStocks = new Map<string, number>();
  for (const item of items) {
    const current = nextStocks.get(item.productId) ?? productsById.get(item.productId)?.stock;
    const product = productsById.get(item.productId);
    if (!product || current === undefined) {
      throw new Error(`Producto no encontrado en inventario: ${item.name}`);
    }
    if (direction === 'deduct') {
      if (current < item.quantity) {
        throw new Error(`Stock insuficiente para ${product.name} (disponible: ${current})`);
      }
      nextStocks.set(item.productId, current - item.quantity);
    } else {
      nextStocks.set(item.productId, current + item.quantity);
    }
  }
  return nextStocks;
}

export function generateOrderCode(now = Date.now()): string {
  const suffix = String(now).slice(-5);
  const rand = Math.floor(10 + Math.random() * 90);
  return `NB-${suffix}${rand}`;
}

export function orderWhatsAppSummary(order: Order): string {
  const lines = order.items.map(item =>
    `• ${item.quantity} × ${item.name} (${money(item.price)} c/u) = ${money(item.price * item.quantity)}`
  );
  return [
    `Hola ${order.customerName}, te escribimos de NexbyteShop sobre tu pedido ${order.code}:`,
    '',
    ...lines,
    '',
    `Estado actual: ${order.status.toUpperCase()}`,
    `Total: ${money(order.total)}`
  ].join('\n');
}
