import assert from 'node:assert/strict';
import test from 'node:test';
import { localCatalog, products } from '../src/data/catalogo.ts';
import { packages } from './helpers/paquetes.ts';
import { MAX_RESALE_PRICE, publicPackageSchema } from '../src/data/paquetes.ts';
import {
  computeProjection,
  customQuoteMessage,
  packageQuoteMessage,
  projectPackage,
  validateCents
} from '../src/utils/paquetes.ts';
import { MAX_QUOTE_LENGTH } from '../src/utils/shop.ts';

const byId = new Map(localCatalog.products.map(product => [product.id, product]));

test('los paquetes publicados son válidos y referencian productos del catálogo', () => {
  assert.equal(packages.length, 4);
  assert.deepEqual(packages.map(pkg => pkg.id), ['inicial', 'emprendedor', 'mayorista', 'personalizado']);
  const known = new Set(products.map(product => product.id));
  for (const pkg of packages) {
    assert.doesNotThrow(() => publicPackageSchema.parse(pkg));
    for (const item of pkg.items) assert(known.has(item.productId));
  }
  assert.equal(packages.filter(pkg => pkg.recommended).length, 1);
});

test('proyección nominal del paquete Emprendedor ($35 → $56, 60 %)', () => {
  const pkg = packages.find(item => item.id === 'emprendedor');
  const result = projectPackage(pkg, byId);
  assert.equal(result.investment, 3500);
  assert.equal(result.revenue, 5600);
  assert.equal(result.grossProfit, 2100);
  assert.equal(result.roiPercent, 60);
  assert.equal(result.units, 13);
  assert.equal(result.expenses, 0);
  assert.equal(result.netProfit, 2100);
  assert.deepEqual(result.lines.map(line => line.subtotal), [1500, 1500, 1800, 800]);
});

test('la calculadora refleja cambios de reventa y gastos adicionales', () => {
  const pkg = packages.find(item => item.id === 'emprendedor');
  const result = projectPackage(pkg, byId, { braid: 400 }, 500);
  assert.equal(result.revenue, 6100);
  assert.equal(result.grossProfit, 2600);
  assert.equal(result.netProfit, 2100);
  assert.equal(result.roiPercent, 74);
  assert.equal(result.lines.find(line => line.product.id === 'braid').subtotal, 2000);
});

test('bordes: entrada inválida, inversión cero y producto desconocido', () => {
  assert.throws(() => validateCents(-1));
  assert.throws(() => validateCents(12.5));
  assert.throws(() => validateCents(MAX_RESALE_PRICE + 1));
  assert.equal(validateCents(0), 0);
  assert.throws(() => computeProjection([], 3500, -100));
  assert.throws(() => computeProjection([{ product: products[0], quantity: 0, unitResale: 100 }], 3500));
  assert.throws(() => computeProjection([{ product: products[0], quantity: 100, unitResale: 100 }], 3500));
  const zero = computeProjection([], 0);
  assert.equal(zero.roiPercent, 0);
  assert.equal(zero.grossProfit, 0);
  assert.throws(() => projectPackage({ ...packages[1], items: [{ productId: 'ghost', quantity: 1, suggestedResalePrice: 100 }] }, byId));
});

test('cotización personalizada incluye cantidades sin precios ni proyecciones', () => {
  const message = customQuoteMessage([{ product: byId.get('air'), quantity: 2 }]);
  assert.match(message, /cotizar un paquete emprendedor/);
  assert.match(message, /2 × Audífonos Air Mini/);
  assert.doesNotMatch(message, /\$|1999|inversión|reventa|ganancia/i);
});

test('mensajes de WhatsApp incluyen el detalle y respetan el límite', () => {
  const pkg = packages.find(item => item.id === 'emprendedor');
  const projection = projectPackage(pkg, byId);
  const message = packageQuoteMessage(pkg, projection);
  assert.match(message, /Paquete Emprendedor \(\$35\.00\)/);
  assert.match(message, /Reventa sugerida estimada: \$56\.00 \(13 unidades\)/);
  assert.match(message, /no garantizan ganancias/);
  assert.ok(message.length <= MAX_QUOTE_LENGTH);
  const long = computeProjection(
    Array.from({ length: 60 }, (_, i) => ({ product: { ...products[0], id: 'ref-' + i, name: 'Á'.repeat(119) }, quantity: 1, unitResale: 300 })),
    2500
  );
  assert.ok(packageQuoteMessage(pkg, long).length <= MAX_QUOTE_LENGTH);
});
