import assert from 'node:assert/strict';
import test from 'node:test';
import { localCatalog } from '../src/data/catalogo.ts';
import { orderSchema, parseCatalog } from '../src/data/schema.ts';
import {
  buildStorefrontCatalog,
  computeOrderTotal,
  computeStockAdjustments,
  orderWhatsAppSummary
} from '../src/services/cms-logic.ts';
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
