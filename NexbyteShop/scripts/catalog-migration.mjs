import { isDeepStrictEqual as equal } from 'node:util';
import { z } from 'zod';
import { categorySchema, cmsCategorySchema, cmsProductSchema, orderSchema, productSchema,
  slideSchema, packageSchema, catalogSchema } from '../src/data/schema.ts';
import { buildStorefrontCatalog, computeOrderTotal } from '../src/services/cms-logic.ts';
import { decode, encode } from './firestore-local.mjs';

const legacySchema = z.strictObject({
  version: z.literal(1),
  categories: categorySchema.array().min(1),
  products: productSchema.omit({ available: true }).extend({
    stock: cmsProductSchema.shape.stock, minStock: cmsProductSchema.shape.minStock
  }).array().min(1),
  featured: slideSchema.array(),
  // No inventar paquetes privados a partir de una lista pública.
  packages: z.array(z.never()).optional()
});

function requireMatch(condition, reason) {
  if (!condition) throw new Error(reason);
}

function read(fields, path) {
  requireMatch(fields[path], 'Falta ' + path);
  return decode({ mapValue: { fields: fields[path] } });
}

function rows(fields, collection, schema) {
  return Object.keys(fields).filter(path => path.startsWith(collection + '/')).flatMap(path => {
    const item = read(fields, path);
    if (collection === 'categories' && item.archived === true) return [];
    const id = path.split('/')[1];
    requireMatch(String(item.id) === id, 'ID inconsistente en ' + path);
    const parsed = schema.safeParse(item);
    requireMatch(parsed.success, 'Revisar campos de ' + path);
    return [parsed.data];
  });
}

function project(fields, featured) {
  const categories = rows(fields, 'categories', cmsCategorySchema);
  const products = rows(fields, 'products', cmsProductSchema).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const packages = rows(fields, 'packages', packageSchema).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const packageIds = new Set(packages.map(pkg => pkg.id));
  const ids = new Set(products.map(p => p.id));
  for (const product of products) {
    if (!product.lastOperation) continue;
    const movement = read(fields, 'movements/' + product.lastOperation);
    requireMatch(movement.changes?.[product.id]?.after === product.stock, 'Saldo inconsistente en ' + product.id);
  }
  for (const order of rows(fields, 'orders', orderSchema)) {
    if (order.lastOperation) {
      const movement = read(fields, 'movements/' + order.lastOperation);
      requireMatch(movement.orderId === order.id && movement.to === order.status, 'Movimiento inconsistente en ' + order.id);
    }
    requireMatch(order.total === computeOrderTotal(order.items)
      && order.items.every(i => i.packageId
        ? packageIds.has(i.packageId) && i.components.every(c => ids.has(c.productId))
        : ids.has(i.productId))
      && order.stockDeducted === ['confirmado', 'enviado', 'entregado'].includes(order.status),
    'Conciliar total, referencias y descuento del pedido ' + order.id);
  }
  const result = buildStorefrontCatalog(categories, products, featured, packages);
  requireMatch(Buffer.byteLength(JSON.stringify(encode(result))) < 900000, 'Catálogo sin margen de tamaño.');
  return result;
}

export function reconcile(fields) {
  const { revision, updatedAt, ...catalog } = read(fields, 'catalogs/storefront');
  const sync = read(fields, 'sync/catalog');
  const gate = read(fields, 'quotes/current');
  requireMatch(Number.isSafeInteger(revision) && revision >= 0 && sync.revision === revision
    && sync.published === revision && equal(gate, { revision }), 'Revisiones sin sincronizar.');
  const expected = project(fields, slideSchema.array().parse(sync.featured ?? catalog.featured));
  const parsed = catalogSchema.parse(catalog);
  // Comparar también la representación original antes de normalizar precios de reventa.
  requireMatch(equal(expected.packages, catalog.packages ?? []) && equal(expected, parsed), 'Diferencia entre inventario privado y catálogo público.');
  return { revision, products: expected.products.length, categories: expected.categories.length };
}

const pack = obj => encode(obj).mapValue.fields;

export function migrate(fields, timestamp) {
  const next = { ...fields };
  const { updatedAt, revision, ...catalog } = read(fields, 'catalogs/storefront');
  const sync = fields['sync/catalog'] ? read(fields, 'sync/catalog') : null;
  if (revision !== undefined || sync) {
    // Instalación 5.1 ya publicada. Solo inicializar la comprobación de cotizaciones.
    requireMatch(sync && revision === sync.published && sync.published === sync.revision, 'Publicación pendiente.');
    next['quotes/current'] ??= pack({ revision });
  } else {
    requireMatch(!fields['quotes/current'], 'Estado de cotización inesperado.');
    const old = legacySchema.parse(catalog);
    const existing = Object.keys(fields).some(path => /^(products|categories)\//.test(path));
    const seen = new Set();
    for (const [order, category] of old.categories.entries()) {
      const path = 'categories/' + category.id;
      requireMatch(!seen.has(path), 'Categoría duplicada.');
      seen.add(path);
      if (!existing) next[path] = pack({ ...category, order, updatedAt: timestamp });
      const { order: rank, updatedAt: time, ...stored } = cmsCategorySchema.parse(read(next, path));
      requireMatch(equal(category, stored), 'Conciliar ' + path);
    }
    for (const product of old.products) {
      const path = 'products/' + product.id;
      requireMatch(!seen.has(path), 'Producto duplicado.');
      seen.add(path);
      if (!existing) next[path] = pack({ ...product, active: true, updatedAt: timestamp });
      const { active, updatedAt: time, lastOperation, ...stored } = cmsProductSchema.parse(read(next, path));
      requireMatch(active && equal(product, stored), 'Conciliar ' + path);
    }
    const result = project(next, old.featured);
    requireMatch(result.products.length === old.products.length && result.categories.length === old.categories.length
      && old.featured.every(s => result.products.some(p => p.id === s.id)), 'Referencias o destacados inconsistentes.');
    next['catalogs/storefront'] = pack({ ...result, revision: 0, updatedAt: timestamp });
    next['sync/catalog'] = pack({ revision: 0, published: 0, featured: old.featured });
    next['quotes/current'] = pack({ revision: 0 });
  }
  reconcile(next);
  return next;
}
