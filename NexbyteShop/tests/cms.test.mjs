import assert from 'node:assert/strict';
import test from 'node:test';
import { localCatalog } from '../src/data/catalogo.ts';
import { orderItemSchema, orderSchema, parseCatalog } from '../src/data/schema.ts';
import {
  buildStorefrontCatalog,
  computeOrderTotal,
  computeStockAdjustments,
  expandOrderDemand,
  orderItemFromPackage,
  orderWhatsAppSummary,
  packageMarginSummary,
  parseUnitPrice,
  productProfit
} from '../src/services/cms-logic.ts';
import { packages as illustrativePackages } from './helpers/paquetes.ts';
import { R2_PUBLIC_URL, resolveImage } from '../src/utils/shop.ts';

const sampleCategories = localCatalog.categories.map((c, i) => ({
  ...c,
  order: i,
  updatedAt: 1000
}));

const sampleProducts = localCatalog.products.map(p => ({
  ...p,
  stock: 10,
  minStock: 3,
  active: true,
  updatedAt: 1000
}));

test('buildStorefrontCatalog filtra productos ocultos y conserva destacados válidos', () => {
  const hiddenFirst = sampleProducts.map(p =>
    p.id === 'pulse' ? { ...p, active: false } : p
  );
  const result = buildStorefrontCatalog(sampleCategories, hiddenFirst, localCatalog.featured);
  assert.equal(result.products.some(p => p.id === 'pulse'), false);
  assert.equal(result.featured.some(f => f.id === 'pulse'), false);
  assert.equal(result.featured.length, 2);
});

test('buildStorefrontCatalog promueve un producto activo si no quedan destacados', () => {
  const onlyFirst = [{ ...sampleProducts[0], active: true }];
  const result = buildStorefrontCatalog(sampleCategories, onlyFirst, []);
  assert.equal(result.featured.length, 1);
  assert.equal(result.featured[0].id, onlyFirst[0].id);
});

test('computeStockAdjustments descuenta, restaura y rechaza stock insuficiente', () => {
  const byId = new Map(sampleProducts.map(p => [p.id, p]));
  const items = [
    { productId: 'air', name: 'Audífonos Air Mini', price: 1999, quantity: 3 },
    { productId: 'braid', name: 'Cable USB-C a USB-C', price: 750, quantity: 2 }
  ];

  const deducted = computeStockAdjustments(byId, items, 'deduct');
  assert.equal(deducted.get('air'), 7);
  assert.equal(deducted.get('braid'), 8);

  const restored = computeStockAdjustments(byId, items, 'restore');
  assert.equal(restored.get('air'), 13);

  assert.throws(
    () => computeStockAdjustments(byId, [{ productId: 'air', name: 'Air', price: 1999, quantity: 25 }], 'deduct'),
    /Stock insuficiente/
  );
});

test('orderSchema, computeOrderTotal y orderWhatsAppSummary validan pedidos completos', () => {
  const items = [{ productId: 'air', name: 'Audífonos Air Mini', price: 1999, quantity: 2 }];
  const total = computeOrderTotal(items);
  assert.equal(total, 3998);

  const order = orderSchema.parse({
    id: 'ord_1',
    code: 'NB-12345',
    customerName: 'Ana López',
    customerPhone: '50370001122',
    channel: 'whatsapp',
    status: 'confirmado',
    items,
    total,
    notes: 'Entrega hoy',
    stockDeducted: true,
    createdAt: 1000,
    updatedAt: 1000
  });

  const msg = orderWhatsAppSummary(order);
  assert.match(msg, /NB-12345/);
  assert.match(msg, /\$39\.98/);
  assert.match(msg, /CONFIRMADO/);
});

test('resolveImage y parseCatalog soportan claves locales, r2: y URLs https', () => {
  assert.equal(resolveImage('product-0'), '/img/product-0.webp');
  assert.equal(resolveImage('/img/custom.webp'), '/img/custom.webp');
  assert.equal(resolveImage('r2:products/test.webp'), `${R2_PUBLIC_URL}/products/test.webp`);
  assert.equal(resolveImage('https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/a.webp'),
    'https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/a.webp');

  const parsed = parseCatalog({
    ...localCatalog,
    products: [
      {
        ...localCatalog.products[0],
        img: 'https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/air.webp'
      },
      ...localCatalog.products.slice(1)
    ]
  }, new Set(localCatalog.products.map(p => p.img)));
  assert.equal(parsed.products[0].img, 'https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/air.webp');
});

test('paquetes en pedidos conservan precio comercial ($35, $70, $35+$5) y agrupan inventario compartido', () => {
  const pkg35 = illustrativePackages.find(p => p.id === 'emprendedor');
  const pkg25 = illustrativePackages.find(p => p.id === 'inicial');
  const onePkg = [orderItemFromPackage(pkg35, 1)];
  assert.equal(computeOrderTotal(onePkg), 3500);

  const twoPkgs = [orderItemFromPackage(pkg35, 2)];
  assert.equal(computeOrderTotal(twoPkgs), 7000);

  const pkgPlusProduct = [
    orderItemFromPackage(pkg35, 1),
    { productId: 'typec', name: 'Cable USB-A a USB-C', price: 500, quantity: 1 }
  ];
  assert.equal(computeOrderTotal(pkgPlusProduct), 4000);

  // Dos paquetes y una línea individual comparten el producto `stand` (2 + 2 + 1 = 5).
  const sharedItems = [
    orderItemFromPackage(pkg35, 1),
    orderItemFromPackage(pkg25, 1),
    { productId: 'stand', name: 'Soporte para celular', price: 950, quantity: 1 }
  ];
  const demand = expandOrderDemand(sharedItems);
  assert.equal(demand.get('stand'), 5);
  assert.equal(demand.get('braid'), 5);
  assert.equal(demand.get('typec'), 5);

  const byId = new Map(sampleProducts.map(p => [p.id, { ...p, stock: 10 }]));
  const deducted = computeStockAdjustments(byId, sharedItems, 'deduct');
  assert.equal(deducted.get('stand'), 5);
  const restored = computeStockAdjustments(byId, sharedItems, 'restore');
  assert.equal(restored.get('stand'), 15);

  const scarce = new Map(sampleProducts.map(p => [p.id, { ...p, stock: p.id === 'stand' ? 4 : 20 }]));
  assert.throws(() => computeStockAdjustments(scarce, sharedItems, 'deduct'), /Stock insuficiente/);
});

test('costos y márgenes internos se calculan en CMS y nunca se publican en catalogs/storefront', () => {
  const withCosts = sampleProducts.map(p => ({
    ...p,
    cost: p.id === 'braid' ? 200 : p.id === 'air' ? 500 : p.id === 'dual' ? 350 : 150
  }));
  const cmsPkg = {
    ...illustrativePackages.find(p => p.id === 'emprendedor'),
    archived: false
  };
  const byId = new Map(withCosts.map(p => [p.id, p]));
  const summary = packageMarginSummary(cmsPkg, byId);
  // 5*200 + 3*500 + 3*350 + 2*150 = 1000 + 1500 + 1050 + 300 = 3850
  assert.equal(summary.totalCost, 3850);
  assert.equal(summary.marginCents, -350);
  assert.equal(summary.availableBundles, 2); // stock 10 / 5 cables = 2

  const archivedPkg = { ...illustrativePackages.find(p => p.id === 'inicial'), archived: true, active: false };
  const published = buildStorefrontCatalog(sampleCategories, withCosts, localCatalog.featured, [cmsPkg, archivedPkg]);
  assert.equal(published.packages.length, 1);
  assert.equal(published.packages[0].id, 'emprendedor');
  for (const item of published.packages[0].items) {
    assert.equal(item.suggestedResalePrice, byId.get(item.productId).price);
  }
  assert.equal(cmsPkg.items[0].suggestedResalePrice, 300);
  assert.ok(published.products.every(p => !('cost' in p) && !('stock' in p) && !('minStock' in p)));
  assert.ok(published.packages.every(p => !('archived' in p) && !('cost' in p) && !('marginCents' in p)));
});

test('precios en centavos y margen sobre venta, incluidos costo cero y pérdida', () => {
  for (const invalid of ['', '-1', '2.991', '1e3', '10000000']) assert.equal(parseUnitPrice(invalid), undefined);
  assert.equal(parseUnitPrice('0'), 0);
  assert.equal(parseUnitPrice('9.99'), 999);
  assert.deepEqual(productProfit(1250, 725), { profit: 525, margin: 42 });
  assert.deepEqual(productProfit(500, 600), { profit: -100, margin: -20 });
  assert.deepEqual(productProfit(500, 0), { profit: 500, margin: 100 });
  assert.deepEqual(productProfit(0, 500), { profit: -500, margin: null });
});

test('solo las líneas de paquete usan el prefijo reservado y deben coincidir con su paquete', () => {
  const line = orderItemFromPackage(illustrativePackages[0]);
  assert.deepEqual(orderItemSchema.parse(line), line);
  assert.throws(() => orderItemSchema.parse({ ...line, productId: 'pkg:otro' }));
  assert.throws(() => orderItemSchema.parse({ ...line, productId: 'air' }));
  const { packageId, components, ...regular } = line;
  assert.throws(() => orderItemSchema.parse(regular));
  assert.doesNotThrow(() => orderItemSchema.parse({ ...regular, productId: 'air' }));
});

test('sin costo o composición no hay margen y un costo explícito de cero sí cuenta', () => {
  const pkg = illustrativePackages[0];
  const costs = new Map(sampleProducts.map(p => [p.id, { ...p, cost: 0 }]));
  assert.equal(packageMarginSummary(pkg, costs).marginPercent, 100);
  delete costs.get(pkg.items[0].productId).cost;
  const partial = packageMarginSummary(pkg, costs);
  assert.equal(partial.missingCostCount, 1);
  assert.equal(partial.marginCents, null);
  assert.equal(partial.marginPercent, null);
  assert.equal(packageMarginSummary({ ...pkg, items: [] }, costs).marginCents, null);
});

test('solo se ofrecen paquetes completos sin divulgar cuántos pueden armarse', () => {
  const pkg = { ...illustrativePackages[1], archived: false };
  const custom = { ...illustrativePackages[3], archived: false };
  function publish(stock) {
    const products = sampleProducts.map(p => p.id === 'braid' ? { ...p, stock } : p);
    return buildStorefrontCatalog(sampleCategories, products, [], [pkg, custom]);
  }
  assert.deepEqual(publish(4).packages.map(p => p.id), ['personalizado']);
  assert.equal(publish(4).products.find(p => p.id === 'braid').available, true);
  assert.deepEqual(publish(5).packages.map(p => p.id), ['emprendedor', 'personalizado']);
  assert.deepEqual(publish(5), publish(50));
});
