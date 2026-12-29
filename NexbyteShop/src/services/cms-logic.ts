import { catalogSchema, packageCartId, publicPackageSchema } from '../data/schema.ts';
import type {
  CatalogData,
  Category,
  CmsCategory,
  CmsPackage,
  CmsProduct,
  Featured,
  Order,
  OrderItem,
  Product,
  PublicPackage
} from '../types/shop.ts';
import { categoryName, money } from '../utils/shop.ts';

export interface PackageMarginSummary {
  totalCost: number;
  missingCostCount: number;
  marginCents: number | null;
  marginPercent: number | null;
  resaleTotal: number;
  availableBundles: number | null;
}

export function parseUnitPrice(value: string): number | undefined {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return undefined;
  const cents = Math.round(Number(value) * 100);
  return cents <= 999_999_999 ? cents : undefined;
}

export function productProfit(price: number, cost: number) {
  const profit = price - cost;
  return { profit, margin: price === 0 ? null : profit * 100 / price };
}

export function checkDeactivation(id: string, packages: CmsPackage[]) {
  const names = packages.filter(pkg => pkg.active && !pkg.archived && pkg.items.some(item => item.productId === id))
    .map(pkg => pkg.name);
  if (names.length) throw new Error('Antes de ocultar el producto, retíralo de estos paquetes activos: ' + names.join(', '));
}

export function resolveProductCost(product: Pick<CmsProduct, 'name' | 'cost'>): number | undefined {
  return product.cost;
}

export function packageMarginSummary(
  pkg: Pick<CmsPackage, 'price' | 'items'>,
  productsById: ReadonlyMap<string, Pick<CmsProduct, 'id' | 'name' | 'cost' | 'stock' | 'active'>>
): PackageMarginSummary {
  let totalCost = 0;
  let missingCostCount = 0;
  let resaleTotal = 0;
  let availableBundles: number | null = null;

  for (const item of pkg.items) {
    resaleTotal += item.suggestedResalePrice * item.quantity;
    const product = productsById.get(item.productId);
    if (!product) {
      missingCostCount += 1;
      availableBundles = 0;
      continue;
    }
    const unitCost = resolveProductCost(product);
    if (unitCost === undefined) missingCostCount += 1;
    else totalCost += unitCost * item.quantity;

    const possible = product.active ? Math.floor(product.stock / item.quantity) : 0;
    availableBundles = availableBundles === null ? possible : Math.min(availableBundles, possible);
  }

  const marginCents = missingCostCount || !pkg.items.length ? null : pkg.price - totalCost;
  const marginPercent = marginCents !== null && pkg.price > 0 ? Math.round((marginCents / pkg.price) * 100) : null;
  return { totalCost, missingCostCount, marginCents, marginPercent, resaleTotal, availableBundles };
}

export function featuredTitle(name: string) {
  return name.trim().slice(0, 70).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
}

export function buildStorefrontCatalog(
  categories: CmsCategory[],
  products: CmsProduct[],
  featured: Featured[],
  packages: CmsPackage[] = []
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

  const byId = new Map(products.map(product => [product.id, product]));
  const publishedPackages: PublicPackage[] = packages
    .filter(pkg => !pkg.archived && pkg.active)
    .filter(pkg => {
      for (const item of pkg.items) {
        if (!activeIds.has(item.productId)) {
          throw new Error('Producto inactivo o inexistente en el paquete ' + pkg.id + ': ' + item.productId);
        }
      }
      // El catálogo solo ofrece paquetes completos. Las cantidades disponibles son privadas.
      if (!pkg.items.length) return pkg.cta === 'cotizar';
      return pkg.items.every(item => byId.get(item.productId)!.stock >= item.quantity);
    })
    .map(pkg => {
      return publicPackageSchema.parse({
        id: pkg.id,
        name: pkg.name,
        price: pkg.price,
        tagline: pkg.tagline,
        description: pkg.description,
        ...(pkg.img ? { img: pkg.img } : {}),
        cta: pkg.cta,
        recommended: pkg.recommended,
        items: pkg.items,
        active: true,
        updatedAt: pkg.updatedAt
      });
    });

  return catalogSchema.parse({
    version: 1,
    categories: sortedCategories,
    products: activeProducts,
    featured: nextFeatured,
    packages: publishedPackages
  });
}

export const packageLineName = (pkg: Pick<PublicPackage, 'name'>) => 'Paquete ' + pkg.name;

export function orderItemFromPackage(pkg: PublicPackage, quantity = 1): OrderItem {
  return {
    productId: packageCartId(pkg.id),
    name: packageLineName(pkg),
    price: pkg.price,
    quantity,
    packageId: pkg.id,
    components: pkg.items.map(({ productId, quantity: componentQty }) => ({ productId, quantity: componentQty }))
  };
}

export function computeOrderTotal(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

// Agrupa la demanda de productos individuales y de los componentes de cada
// paquete antes de validar existencias. El precio del paquete no interviene.
export function expandOrderDemand(items: OrderItem[]): Map<string, number> {
  const demand = new Map<string, number>();
  for (const item of items) {
    if (item.packageId) {
      if (!item.components?.length) throw new Error(`Paquete sin composición: ${item.name}`);
      for (const component of item.components) {
        demand.set(component.productId, (demand.get(component.productId) ?? 0) + component.quantity * item.quantity);
      }
    } else {
      demand.set(item.productId, (demand.get(item.productId) ?? 0) + item.quantity);
    }
  }
  return demand;
}

export function computeStockAdjustments(
  productsById: ReadonlyMap<string, Pick<CmsProduct, 'id' | 'name' | 'stock'>>,
  items: OrderItem[],
  direction: 'deduct' | 'restore'
): Map<string, number> {
  const demand = expandOrderDemand(items);
  const nextStocks = new Map<string, number>();
  for (const [productId, quantity] of demand) {
    const product = productsById.get(productId);
    if (!product) {
      throw new Error(`Producto no encontrado en inventario: ${productId}`);
    }
    const current = nextStocks.get(productId) ?? product.stock;
    if (direction === 'deduct') {
      if (current < quantity) {
        throw new Error(`Stock insuficiente para ${product.name} (disponible: ${current})`);
      }
      nextStocks.set(productId, current - quantity);
    } else {
      nextStocks.set(productId, current + quantity);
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
