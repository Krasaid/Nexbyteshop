import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CART_STORAGE_KEY,
  FAVORITES_STORAGE_KEY,
  STORAGE_VERSION,
  imageOrigin,
  imageOrigins,
  imageRefSchema,
  isAllowedImageRef,
  parseCatalog,
  parseStoredCart,
  parseStoredFavorites,
  storedCart,
  storedFavorites
} from '../src/data/schema.ts';
import { localCatalog } from '../src/data/catalogo.ts';
import {
  dollars,
  money,
  MAX_QUOTE_LENGTH,
  MAX_SEARCH_TERM,
  R2_PUBLIC_URL,
  quoteMessage,
  resolveImage,
  sanitizeSearch
} from '../src/utils/shop.ts';

const FALLBACK = '/img/product-0.webp';

test('localStorage: migra el formato anterior del carrito y descarta entradas inválidas', () => {
  const legacy = JSON.parse('{"air":2,"ghost":1,"pulse":0,"cable":100,"bad id":2,"__proto__":3,"constructor":1,"air.5":1}');
  const { items, migrated } = parseStoredCart(legacy);
  assert.equal(migrated, true);
  assert.deepEqual(items, { air: 2, ghost: 1 });
});

test('localStorage: acepta el formato con versión y rechaza cantidades o claves inválidas', () => {
  const good = parseStoredCart(storedCart({ air: 1, pulse: 99 }));
  assert.equal(good.migrated, false);
  assert.deepEqual(good.items, { air: 1, pulse: 99 });
  assert.deepEqual(storedCart({ air: 1 }), { version: STORAGE_VERSION, items: { air: 1 } });

  const corrupt = parseStoredCart({
    version: STORAGE_VERSION,
    items: JSON.parse('{"__proto__":2,"constructor":1,"toString":3,"air":1.5,"cable":5,"pulse":100,"ok":3}')
  });
  assert.deepEqual(corrupt.items, { cable: 5, ok: 3 });
  assert.equal(corrupt.migrated, true);

  assert.deepEqual(parseStoredCart(null).items, {});
  assert.deepEqual(parseStoredCart('texto').items, {});
  assert.deepEqual(parseStoredCart([1, 2]).items, {});
  assert.deepEqual(parseStoredCart({ version: 99, items: { air: 1 } }).items, {});
});

test('localStorage: migrate favoritos, deduplica y descarta IDs desconocidos o de prototipo', () => {
  const legacy = parseStoredFavorites(['air', 'ghost', 'air', 'pulse', '__proto__', 7, null]);
  assert.equal(legacy.migrated, true);
  assert.deepEqual(legacy.items, ['air', 'ghost', 'pulse']);

  const versioned = parseStoredFavorites(storedFavorites(['air', 'air', 'cable']));
  assert.equal(versioned.migrated, true);
  assert.deepEqual(versioned.items, ['air', 'cable']);

  const clean = parseStoredFavorites(storedFavorites(['air']));
  assert.equal(clean.migrated, false);
  assert.deepEqual(clean.items, ['air']);
  assert.deepEqual(storedFavorites(['air']), { version: STORAGE_VERSION, items: ['air'] });
  assert.equal(CART_STORAGE_KEY, 'nexbyte.cart');
  assert.equal(FAVORITES_STORAGE_KEY, 'nexbyte.fav');
});

test('imageRefSchema: solo acepta slugs locales, /img/<archivo>.webp, r2:(products|img)/ y https del host de R2', () => {
  const allowed = [
    'product-0',
    '/img/product-0.webp',
    'r2:products/test.webp',
    'r2:img/test.webp',
    `${R2_PUBLIC_URL}/products/test.webp`,
    `${R2_PUBLIC_URL}/img/test.webp`
  ];
  for (const ref of allowed) assert.equal(imageRefSchema.safeParse(ref).success, true, ref);

  const rejected = [
    '',
    'javascript:alert(1)',
    'data:image/webp;base64,AAAA',
    'http://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/products/a.webp',
    'https://evil.example.com/products/a.webp',
    `${R2_PUBLIC_URL}.evil.com/products/a.webp`,
    'https://user:pass@pub-c517fc5f55eb4054aad141379087e6c8.r2.dev/products/a.webp',
    `${R2_PUBLIC_URL}/products/a.webp?x=1`,
    `${R2_PUBLIC_URL}/products/a.webp#x`,
    `${R2_PUBLIC_URL}/../secret.webp`,
    `${R2_PUBLIC_URL}/products/a.svg`,
    '/img/../secret.webp',
    '/img/a/b.webp',
    '/img//a.webp',
    '/img/a.svg',
    '/img/a.webp?x=1',
    'r2:products/../x.webp',
    'r2:products/a/b.webp',
    'r2:other/a.webp',
    'r2:products/a.svg',
    'r2:',
    'a b'
  ];
  for (const ref of rejected) assert.equal(imageRefSchema.safeParse(ref).success, false, ref);
});

test('imageOrigins: añade el host del Worker configurado y nunca orígenes http', () => {
  const origins = imageOrigins({
    PUBLIC_R2_UPLOAD_URL: 'https://subidas.nexbyte.workers.dev/',
    PUBLIC_R2_BASE: 'http://inseguro.example.com'
  });
  assert.equal(isAllowedImageRef('https://subidas.nexbyte.workers.dev/products/a.webp', origins), true);
  assert.equal(isAllowedImageRef('https://subidas.nexbyte.workers.dev/products/a.webp'), false);
  assert.equal(origins.has('http://inseguro.example.com'), false);
  assert.equal(isAllowedImageRef('https://inseguro.example.com/img/a.webp', origins), false);
});

test('resolveImage: resuelve referencias válidas y devuelve el respaldo local para las inválidas', () => {
  assert.equal(resolveImage('product-0'), FALLBACK);
  assert.equal(resolveImage('pulse'), '/img/pulse.webp');
  assert.equal(resolveImage('/img/custom.webp'), '/img/custom.webp');
  assert.equal(resolveImage('r2:products/test.webp'), `${R2_PUBLIC_URL}/products/test.webp`);
  assert.equal(resolveImage(`${R2_PUBLIC_URL}/img/x.webp`), `${R2_PUBLIC_URL}/img/x.webp`);
  for (const bad of ['javascript:alert(1)', 'data:image/webp;base64,AAAA', 'https://evil.example/x.webp', '/img/../x.webp', 'r2:products/../x.webp']) {
    assert.equal(resolveImage(bad), '/img/product-0.webp', bad);
  }
});

test('parseCatalog rechaza imágenes fuera de la allowlist', () => {
  assert.doesNotThrow(() => parseCatalog(localCatalog));
  const bad = structuredClone(localCatalog);
  bad.products[0].img = 'javascript:alert(1)';
  assert.throws(() => parseCatalog(bad));
});

test('sanitizeSearch: elimina correos y teléfonos y acota la longitud', () => {
  assert.equal(sanitizeSearch('audífonos bluetooth'), 'audífonos bluetooth');
  assert.equal(sanitizeSearch('contacto juan@example.com urgente'), 'contacto urgente');
  assert.equal(sanitizeSearch('llamar al +503 7923-4059 hoy'), 'llamar al hoy');
  assert.equal(sanitizeSearch('79234059'), '');
  assert.equal(sanitizeSearch('a@b.co'), '');
  assert.ok(sanitizeSearch('x'.repeat(500)).length <= MAX_SEARCH_TERM);
  assert.equal(sanitizeSearch('   '), '');
});

test('quoteMessage conserva cada referencia y el total incluso al superar el límite del enlace', () => {
  for (const size of [10, 60]) {
    const lines = Array.from({ length: size }, (_, i) => ({
      product: { id: 'ref-' + i, name: 'Á'.repeat(119), price: 1000 },
      quantity: i + 1
    }));
    const message = quoteMessage(lines);
    assert.equal(message.length <= MAX_QUOTE_LENGTH, size === 10);
    assert.deepEqual(message.split('\n').filter(line => line.startsWith('•')), lines.map(({ product, quantity }) =>
      `• ${quantity} × #${product.id} = $${quantity * 10}.00`));
    assert.ok(message.includes('Total estimado: $' + (size * (size + 1) * 5) + '.00'));
    assert.ok(message.endsWith('opciones de entrega?'));
  }

  const short = quoteMessage([{ product: { id: 'usb', name: 'Cable USB-C 2m', price: 999 }, quantity: 2 }]);
  assert.match(short, /^¡Hola, NexbyteShop!/);
  assert.match(short, /2 × Cable USB-C 2m/);
  assert.match(short, /Total estimado: \$19\.98/);
  assert.ok(!short.includes('producto(s) más'));
});

test('R2 solo admite orígenes HTTPS completos sin rutas, credenciales ni comodines', () => {
  assert.equal(imageOrigin('https://imagenes.example/'), 'https://imagenes.example');
  for (const bad of ['http://imagenes.example', 'https://*.example', 'https://user@imagenes.example',
    'https://imagenes.example/upload', 'https://imagenes.example?query', 'incompleto']) {
    assert.equal(imageOrigin(bad), '');
  }
});

test('montos en USD usan centavos enteros y conservan dos decimales', () => {
  assert.equal(dollars(1999), 19.99);
  assert.equal(money(850), '$8.50');
  assert.equal(money(1999 + 2 * 750), '$34.99');
});
