import { expect, test, type Page } from '@playwright/test';

import { firestoreRoute, respond } from './helpers/catalog';
import { localCatalog } from '../src/data/catalogo';

async function ready(page: Page) {
  await page.waitForSelector('astro-island:not([ssr])', { state: 'attached' });
  await expect(page.locator('#grid')).toBeVisible();
}

test.beforeEach(async ({ page, context }) => {
  page.on('pageerror', error => { throw error; });
  // SDK real, respuestas locales. No enviar tráfico a Analytics ni a WhatsApp.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'firestore.googleapis.com' && url.pathname.endsWith('documents:batchGet')) return respond(route);
    if (url.hostname === 'wa.me') return route.fulfill({ status: 204 });
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'firebase.googleapis.com') {
      return route.fulfill({ json: { appId: '1:353057843207:web:f1f5f3309b96cb25b922a2', measurementId: 'G-52SLT8C8J3' } });
    }
    if (url.hostname === 'firebaseinstallations.googleapis.com') {
      return route.fulfill({ json: { fid: 'c000000000000000000000', refreshToken: 'local', authToken: { token: 'local', expiresIn: '604800s' } } });
    }
    if (url.hostname === 'www.googletagmanager.com') return route.fulfill({ contentType: 'application/javascript', body: '' });
    return route.abort();
  });
  await page.goto('/');
  await ready(page);
});

test('carrusel, detalle, búsqueda, categorías y orden', async ({ page }) => {
  await expect(page.locator('article')).toHaveCount(10);
  await page.click('#prev');
  await expect(page.locator('#headline')).toHaveText('Carga donde sea.');
  await page.click('#next');
  await page.click('[data-slide="1"]');
  await page.click('#feature');
  await expect(page.locator('#panelTitle')).toHaveText('Bocina Bluetooth Beat');
  await expect(page.locator('.ask')).toHaveAttribute('href', /^https:\/\/wa.me\/50379234059/);
  await page.keyboard.press('Escape');
  await page.fill('#query', 'audifonos');
  await expect(page.locator('article')).toHaveCount(3);
  await expect(page.locator('#hero')).toBeHidden();
  await page.fill('#query', 'noexiste');
  await expect(page.locator('.empty h3')).toHaveText('Sin resultados');
  await page.click('#clear');
  await page.click('[data-category="2"]');
  await expect(page.locator('article')).toHaveCount(2);
  await page.selectOption('#order', 'low');
  await expect(page.locator('.buy strong').first()).toHaveText('$4.99');
  await page.selectOption('#order', 'high');
  await expect(page.locator('.buy strong').first()).toHaveText('$7.50');
  await page.click('[data-reset]');
  await expect(page.locator('article')).toHaveCount(10);
});

test('favoritos, carrito persistente, cantidades y cotización', async ({ page }) => {
  await page.click('[data-like="air"]');
  await page.click('[data-detail="air"]');
  await page.click('[data-step="1"]');
  await page.click('#panel [data-add]');
  await page.click('[data-add="braid"]');
  await page.click('#goCart');
  await page.click('[data-id="braid"][data-step="1"]');
  await page.click('[data-id="air"][data-step="-1"]');
  await expect(page.locator('.checkout strong')).toHaveText('$34.99');
  await page.reload();
  await ready(page);
  await expect(page.locator('#count')).toHaveText('3');
  await page.click('#favorites');
  await expect(page.locator('article')).toHaveCount(1);
  await page.click('[data-like="air"]');
  await expect(page.locator('.empty h3')).toHaveText('Aún no tienes favoritos');
  await page.click('#cart');
  const request = page.waitForRequest('https://wa.me/**');
  await page.click('[data-quote]');
  const link = new URL((await request).url());
  expect(link.origin + link.pathname).toBe('https://wa.me/50379234059');
  expect(link.searchParams.get('text')).toBe([
    '¡Hola, NexbyteShop! Quisiera cotizar estos productos:', '',
    '• 1 × Audífonos Air Mini ($19.99 c/u) #air = $19.99',
    '• 2 × Cable USB-C a USB-C ($7.50 c/u) #braid = $15.00', '',
    'Total estimado: $34.99', '¿Me confirman disponibilidad, precio final y opciones de entrega?'
  ].join('\n'));
  await page.click('[data-remove="air"]');
  await page.click('[data-remove="braid"]');
  await page.click('[data-browse]');
  await expect(page.locator('article')).toHaveCount(10);
});

test('recupera datos anteriores y respeta el máximo de 99', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('nexbyte.cart', JSON.stringify({ air: 99, ghost: 6, pulse: -1, cable: 100 }));
    localStorage.setItem('nexbyte.fav', JSON.stringify(['air', 'ghost', 'air']));
  });
  await page.reload();
  await ready(page);
  await expect(page.locator('#count')).toHaveText('99');
  await expect(page.locator('[data-like="air"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-add="air"]');
  await expect(page.locator('#toast')).toContainText('Máximo de 99 unidades');
  await page.click('#cart');
  await expect(page.locator('[data-step="1"]')).toBeDisabled();
});

test('Firebase Analytics inicializa y encola los seis eventos', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const sdk = window.nexbyteFirebase!;
    return (await sdk.analyticsReady)?.app.options.measurementId;
  })).toBe('G-52SLT8C8J3');
  await page.fill('#query', 'Air');
  await page.press('#query', 'Enter');
  await page.click('[data-like="air"]');
  await page.click('[data-detail="air"]');
  await page.click('#panel [data-add]');
  await page.click('#goCart');
  const navigation = page.waitForRequest('https://wa.me/**');
  await page.click('[data-quote]');
  await navigation;
  await page.click('[data-remove="air"]');
  const events = () => page.evaluate(() => {
    const layer = (window as Window & { dataLayer?: IArguments[] }).dataLayer ?? [];
    return layer.filter(entry => entry[0] === 'event').map(entry => [entry[1], entry[2]]);
  });
  await expect.poll(async () => (await events()).length).toBe(6);
  const actual = await events();
  expect(actual[0]).toMatchObject(['search', { search_term: 'Air' }]);
  expect(actual.slice(1).map(([name]) => name)).toEqual([
    'add_to_wishlist', 'view_item', 'add_to_cart', 'begin_checkout', 'remove_from_cart'
  ]);
  for (const [, payload] of actual.slice(1)) {
    expect(payload).toMatchObject({ currency: 'USD', value: 19.99, items: [{
      item_id: 'air', item_name: 'Audífonos Air Mini', item_category: 'Audífonos', price: 19.99, quantity: 1
    }] });
  }
});

test('cuadrícula adaptable sin desbordamiento', async ({ page }) => {
  for (const width of [320, 375, 390, 580, 760, 768, 950, 1024, 1150, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const result = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      columns: getComputedStyle(document.querySelector('#grid')!).gridTemplateColumns.split(' ').length
    }));
    expect(result).toEqual({ width, columns: width <= 760 ? 2 : width <= 950 ? 3 : 4 });
  }
});

test('el carrito funciona aunque falten almacenamiento y Analytics', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Bloqueado'); } });
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  await page.reload();
  await ready(page);
  expect(await page.evaluate(async () => await window.nexbyteFirebase!.analyticsReady)).toBeNull();
  await page.click('[data-like="air"]');
  await page.click('[data-add="air"]');
  await page.click('#cart');
  await expect(page.locator('.checkout strong')).toHaveText('$19.99');
  await page.click('.checkout [data-close]');
  await expect(page.locator('#cart')).toBeFocused();
  await page.click('#favorites');
  await expect(page.locator('article')).toHaveCount(1);
});

test('carga lenta, documento ausente, catálogo vacío y reintento', async ({ page }) => {
  await page.click('[data-add="air"]');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let reads = 0;
  await page.route(firestoreRoute, async route => {
    reads++;
    if (reads === 1) {
      await gate;
      return respond(route, null);
    }
    return respond(route, reads === 2 ? { version: 1, categories: [], products: [], featured: [] } : localCatalog);
  });
  await page.reload();
  await expect(page.locator('[data-catalog-loading]')).toBeVisible();
  await expect(page.locator('#cart')).toBeDisabled();
  await expect(page.locator('article, [data-quote]')).toHaveCount(0);
  release();
  await expect(page.locator('[data-catalog-error]')).toBeVisible();
  await page.click('[data-retry]');
  await expect(page.locator('[data-catalog-empty]')).toBeVisible();
  await page.click('[data-retry]');
  await expect(page.locator('article')).toHaveCount(10);
});

test('precio modificado exige revisar y cotizar otra vez', async ({ page }) => {
  await page.click('[data-add="air"]');
  await page.click('#cart');
  const next = structuredClone(localCatalog);
  next.products[0].price = 2200;
  await page.route(firestoreRoute, route => respond(route, next));
  const messages: string[] = [];
  page.on('request', req => { if (req.url().startsWith('https://wa.me/')) messages.push(req.url()); });
  await page.click('[data-quote]');
  await expect(page.locator('#panel [role=alert]')).toContainText('Cambió');
  await expect(page.locator('.checkout strong')).toHaveText('$22.00');
  expect(messages).toHaveLength(0);
  await page.click('[data-quote]');
  await expect.poll(() => messages.length).toBe(1);
  expect(new URL(messages[0]).searchParams.get('text')).toContain('Total estimado: $22.00');
});

test('bloquea cotización sin conexión y al agotarse el producto', async ({ page }) => {
  await page.click('[data-add="air"]');
  await page.click('#cart');
  const next = structuredClone(localCatalog);
  next.products[0].available = false;
  await page.route(firestoreRoute, route => respond(route, next));
  await page.route(firestoreRoute, route => route.abort(), { times: 1 });
  let sent = false;
  page.on('request', req => { if (req.url().startsWith('https://wa.me/')) sent = true; });
  await page.click('[data-quote]');
  await expect(page.locator('#panel [role=alert]')).toContainText('conexión');
  await page.click('[data-quote]');
  await expect(page.locator('.line small')).toContainText('Agotado');
  expect(sent).toBe(false);
});

test('rechaza documento con campos privados y falla sin conexión', async ({ page }) => {
  const legacy = { ...localCatalog, products: localCatalog.products.map(p => ({ ...p, stock: 10, minStock: 3 })) };
  await page.route(firestoreRoute, route => respond(route, legacy));
  await page.reload();
  await expect(page.locator('[data-catalog-error]')).toBeVisible();
  await page.route(firestoreRoute, route => route.abort());
  await page.reload();
  await expect(page.locator('[data-catalog-error]')).toBeVisible();
  await expect(page.locator('article, [data-quote]')).toHaveCount(0);
});

test('el tiempo de espera vence y una lectura tardía no reemplaza el reintento', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(firestoreRoute, async route => {
    await gate;
    return respond(route, null);
  }, { times: 1 });
  await page.clock.install();
  const request = page.waitForRequest(firestoreRoute);
  await page.reload();
  await request;
  await page.clock.fastForward(10_100);
  await expect(page.locator('[data-catalog-error]')).toBeVisible();
  await page.click('[data-retry]');
  await expect(page.locator('article')).toHaveCount(10);
  const response = page.waitForResponse(firestoreRoute);
  release();
  await response;
  await expect(page.locator('#cart')).toBeEnabled();
});

test('un cambio de cantidad durante la lectura invalida la cotización en curso', async ({ page }) => {
  await page.click('[data-add="air"]');
  await page.click('#cart');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(firestoreRoute, async route => {
    await gate;
    return respond(route);
  });
  const sent: string[] = [];
  page.on('request', req => { if (req.url().startsWith('https://wa.me/')) sent.push(req.url()); });
  await page.click('[data-quote]');
  await expect(page.locator('[data-quote]')).toBeDisabled();
  await page.click('[data-id="air"][data-step="1"]');
  release();
  await expect(page.locator('[data-quote]')).toBeEnabled();
  await expect(page.locator('.checkout strong')).toHaveText('$39.98');
  expect(sent).toHaveLength(0);
});

test('acceso por teclado y encabezado estable al filtrar', async ({ page }) => {
  await page.keyboard.press('Tab');
  await expect(page.getByText('Saltar al contenido')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.fill('#query', 'Air');
  await expect(page.locator('h1')).toHaveText(/NexbyteShop/);
  await expect(page.locator('#hero')).toBeHidden();
  await expect(page.locator('article')).toHaveCount(1);
});

test('imagen caída y producto agotado conservan la consulta sin permitir agregar', async ({ page }) => {
  const catalog = structuredClone(localCatalog);
  catalog.products[0].available = false;
  catalog.featured = catalog.featured.slice(0, 1);
  await page.route(firestoreRoute, route => respond(route, catalog));
  await page.route('**/img/product-0.webp', route => route.abort());
  await page.reload();
  await ready(page);
  await expect(page.locator('#next')).toBeHidden();
  const card = page.locator('article').filter({ hasText: 'Audífonos Air Mini' });
  await expect(card).toContainText('Imagen no disponible');
  await expect(card).toContainText('Agotado');
  await expect(card.locator('[data-add]')).toHaveCount(0);
  await card.locator('[data-detail]').click();
  await expect(page.locator('#panel [data-add]')).toBeDisabled();
  await expect(page.locator('#panel .ask')).toHaveAttribute('href', /^https:\/\/wa.me\//);
});

test('una cotización que excede el enlace permite copiar todo y no abre WhatsApp', async ({ page }) => {
  const catalog = structuredClone(localCatalog);
  catalog.products = Array.from({ length: 60 }, (_, i) => ({
    ...localCatalog.products[0], id: 'ref-' + i, price: 1000, name: 'Á'.repeat(119)
  }));
  catalog.featured = [{ ...catalog.featured[0], id: 'ref-0' }];
  await page.route(firestoreRoute, route => respond(route, catalog));
  await page.evaluate(ids => {
    localStorage.setItem('nexbyte.cart', JSON.stringify(Object.fromEntries(ids.map(id => [id, 1]))));
  }, catalog.products.map(p => p.id));
  await page.reload();
  await ready(page);
  await page.click('#cart');
  const messages: string[] = [];
  page.on('request', req => { if (req.url().startsWith('https://wa.me/')) messages.push(req.url()); });
  await page.click('[data-quote]');
  const text = await page.getByLabel('Cotización completa', { exact: true }).inputValue({ timeout: 5000 });
  expect(text.match(/#ref-\d+/g)).toEqual(catalog.products.map(p => '#' + p.id));
  expect(text).toContain('Total estimado: $600.00');
  expect(messages).toHaveLength(0);
});

test('cotización suspendida por publicación pendiente o revisión distinta y recuperación', async ({ page }) => {
  const messages: string[] = [];
  page.on('request', req => { if (req.url().startsWith('https://wa.me/')) messages.push(req.url()); });
  await page.click('[data-add="air"]');
  await page.click('#cart');
  let state = 'pending';
  await page.route(firestoreRoute, route => {
    if (state === 'pending' && route.request().postData()?.includes('/documents/quotes/current')) {
      return route.fulfill({ status: 403, json: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'pending' } } });
    }
    return respond(route, { ...localCatalog, revision: state === 'changed' ? 2 : 1 });
  });
  for (const mode of ['pending', 'changed']) {
    state = mode;
    await page.click('[data-quote]');
    await expect(page.locator('#panel [role=alert]')).toContainText('en pausa');
    expect(messages).toHaveLength(0);
  }
  state = 'ready';
  await page.click('[data-quote]');
  await expect.poll(() => messages.length).toBe(1);
});

test('destacado con título largo: texto, precio e imagen completos y sin superposición', async ({ page }) => {
  const catalog = structuredClone(localCatalog);
  const long = 'Audífonos Inalámbricos 4 en 1 Hi-Res Audio – Modelo BE-34 (BAIQIYA)';
  catalog.featured = [{ ...catalog.featured[0], tag: 'Destacado', title: long, subtitle: 'Audífonos' }];
  await page.route(firestoreRoute, route => respond(route, catalog));
  await page.reload();
  await ready(page);
  await expect(page.locator('#headline')).toHaveText(long);
  await expect(page.locator('#heroPrice')).toBeVisible();
  const box = await page.evaluate(() => {
    const rect = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const title = document.querySelector('#headline') as HTMLElement;
    return {
      hero: rect('#hero'), title: rect('#headline'), media: rect('#feature'),
      price: rect('#heroPrice'), button: rect('#see'),
      titleClipped: title.scrollHeight > title.clientHeight + 2,
      priceDisplay: getComputedStyle(document.querySelector('#heroPrice')!).display
    };
  });
  expect(box.priceDisplay).not.toBe('none');
  expect(box.titleClipped).toBe(false);
  for (const r of [box.title, box.media, box.price, box.button]) {
    expect(r.top).toBeGreaterThanOrEqual(box.hero.top - 1);
    expect(r.bottom).toBeLessThanOrEqual(box.hero.bottom + 1);
    expect(r.left).toBeGreaterThanOrEqual(box.hero.left - 1);
    expect(r.right).toBeLessThanOrEqual(box.hero.right + 1);
  }
  const stacked = box.media.top >= box.title.bottom - 1 || box.title.top >= box.media.bottom - 1;
  const sideBySide = box.media.left >= box.title.right - 1 || box.title.left >= box.media.right - 1;
  expect(stacked || sideBySide).toBe(true);
});
