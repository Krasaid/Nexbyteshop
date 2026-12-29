import { expect, test } from '@playwright/test';

import { localCatalog } from '../src/data/catalogo';
import { packages as illustrativePackages } from './helpers/paquetes';
import { firestoreRoute, respond } from './helpers/catalog';

test.beforeEach(async ({ page, context }) => {
  page.on('pageerror', error => { throw error; });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'firestore.googleapis.com' && url.pathname.endsWith('documents:batchGet')) return respond(route, { ...localCatalog, packages: illustrativePackages });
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
  await page.goto('/emprendedores/');
  await expect(page.locator('#paquetes')).toBeVisible();
});

test('hero, paquetes y ficha con calculadora de ganancias', async ({ page }) => {
  // La calculadora usa los precios públicos del catálogo, no los valores internos.
  const retail = new Map(illustrativePackages[1].items.map(i => [i.productId, i.suggestedResalePrice]));
  await page.route(firestoreRoute, route => respond(route, {
    ...localCatalog, packages: illustrativePackages,
    products: localCatalog.products.map(p => ({ ...p, price: retail.get(p.id) ?? p.price }))
  }));
  await page.reload();
  await expect(page.locator('#empHeroTitle')).toHaveText('Tu negocio comienza desde $25');
  await expect(page.locator('.empCard')).toHaveCount(4);
  await expect(page.locator('.empCard .badge')).toHaveText('Recomendado');
  await page.click('[data-package="emprendedor"]');
  await expect(page.locator('#empDialogTitle')).toHaveText('Paquete Emprendedor — $35.00');
  await expect(page.locator('#empDialog .empTable tbody tr')).toHaveCount(4);
  await expect(page.locator('#empDialog .empTable tfoot td').last()).toHaveText('$56.00');
  await expect(page.locator('#empDialog .empCalc')).toContainText('$21.00');
  await expect(page.locator('#empDialog .empCalc')).toContainText('60 %');
  await page.fill('#empDialog input[aria-label="Reventa unitaria de Cable USB-C a USB-C"]', '4.00');
  await expect(page.locator('#empDialog .empTable tfoot td').last()).toHaveText('$61.00');
  await expect(page.locator('#empDialog .empCalc')).toContainText('74 %');
  await page.locator('#empDialog input[placeholder="0.00"]').fill('5.00');
  await expect(page.locator('#empDialog .empNet')).toContainText('$21.00');
  await page.locator('#empDialog input[placeholder="0.00"]').fill('abc');
  await expect(page.locator('#empDialog [role=alert]')).toContainText('gastos adicionales válidos');
  await page.locator('#empDialog input[placeholder="0.00"]').fill('0.00');
  const request = page.waitForRequest('https://wa.me/**');
  await page.click('#empDialog .empWhatsapp');
  const url = new URL((await request).url());
  expect(url.pathname).toBe('/50379234059');
  expect(url.searchParams.get('text')).toContain('Paquete Emprendedor ($35.00)');
  expect(url.searchParams.get('text')).toContain('$61.00');
});

test('paquete de $35, dos paquetes ($70), combinación con producto y componentes protegidos', async ({ page }) => {
  await page.click('[data-package="emprendedor"]');
  await page.click('#empDialog .empActions .pill:not(.empWhatsapp)');
  await expect(page.locator('#empDialog .empNotice')).toContainText('Paquete agregado al carrito con su precio comercial ($35.00)');
  await page.keyboard.press('Escape');
  await page.goto('/');
  await expect(page.locator('#count')).toHaveText('1');
  await page.click('#cart');
  await expect(page.locator('.line')).toHaveCount(1);
  await expect(page.locator('.line')).toContainText('Paquete Emprendedor');
  await expect(page.locator('.pkgSummary')).toContainText('5 × Cable USB-C a USB-C');
  await expect(page.locator('.checkout strong')).toHaveText('$35.00');
  // Los componentes internos del paquete no tienen steppers editables en el carrito.
  await expect(page.locator('.line .stepper')).toHaveCount(1);

  // Dos paquetes de $35 totalizan $70.00.
  await page.click('[data-id="pkg:emprendedor"][data-step="1"]');
  await expect(page.locator('#count')).toHaveText('2');
  await expect(page.locator('.checkout strong')).toHaveText('$70.00');

  // Un paquete de $35 + un producto de $4.99 totalizan $39.99 y se cotizan juntos.
  await page.click('[data-id="pkg:emprendedor"][data-step="-1"]');
  await page.click('[data-close]');
  await page.click('[data-add="typec"]');
  await page.click('#goCart');
  await expect(page.locator('.line')).toHaveCount(2);
  await expect(page.locator('.checkout strong')).toHaveText('$39.99');

  const request = page.waitForRequest('https://wa.me/**');
  await page.click('[data-quote]');
  const text = new URL((await request).url()).searchParams.get('text') ?? '';
  expect(text).toContain('1 × Paquete Emprendedor ($35.00 c/u) #pkg:emprendedor = $35.00');
  expect(text).toContain('1 × Cable USB-A a USB-C ($4.99 c/u) #typec = $4.99');
  expect(text).toContain('Total estimado: $39.99');
});

test('cambio de precio del paquete durante la cotización bloquea el envío y actualiza el carrito', async ({ page }) => {
  await page.click('[data-package="emprendedor"]');
  await page.click('#empDialog .empActions .pill:not(.empWhatsapp)');
  await page.keyboard.press('Escape');
  await page.goto('/');
  await page.click('#cart');
  await expect(page.locator('.checkout strong')).toHaveText('$35.00');

  const updated = {
    ...localCatalog,
    packages: illustrativePackages.map(pkg => pkg.id === 'emprendedor' ? { ...pkg, price: 3900 } : pkg)
  };
  await page.route(firestoreRoute, route => respond(route, updated));

  const sent: string[] = [];
  page.on('request', req => { if (req.url().startsWith('https://wa.me/')) sent.push(req.url()); });
  await page.click('[data-quote]');
  await expect(page.locator('#panel [role=alert]')).toContainText('Cambió');
  await expect(page.locator('.checkout strong')).toHaveText('$39.00');
  expect(sent).toHaveLength(0);
});

test('compatibilidad con carrito legado + paquete en localStorage', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('nexbyte.cart', JSON.stringify({ air: 1, 'pkg:emprendedor': 1 }));
  });
  await page.reload();
  await expect(page.locator('#count')).toHaveText('2');
  await page.click('#cart');
  await expect(page.locator('.line')).toHaveCount(2);
  await expect(page.locator('.checkout strong')).toHaveText('$54.99');
});

test('cotización personalizada sin precios, mínimo ni cambios al carrito', async ({ page }) => {
  const card = page.locator('.empCard').filter({ hasText: 'Personalizado' });
  await expect(card).not.toContainText('$');
  await card.getByText('Elegir productos').click();
  const builder = page.locator('#arma-tu-paquete');
  await expect(builder.getByText('Cotizar por WhatsApp')).toBeDisabled();
  await builder.getByLabel('Sumar Cable USB-A a USB-C').click();
  const link = builder.getByRole('link', { name: 'Cotizar por WhatsApp' });
  await expect(link).toHaveAttribute('href', /wa\.me\/50379234059/);
  await builder.getByLabel('Sumar Cable USB-A a USB-C').click();
  await builder.getByLabel('Sumar Audífonos Air Mini').click();
  await expect(builder).toContainText('3 unidades');
  await expect(builder).not.toContainText(/\$|reventa|inversión|ganancia/i);
  const request = page.context().waitForEvent('request', req => req.url().startsWith('https://wa.me/'));
  await link.click();
  const message = new URL((await request).url()).searchParams.get('text')!;
  expect(message).toContain('cotizar un paquete emprendedor');
  expect(message).toContain('2 × Cable USB-A a USB-C');
  expect(message).toContain('1 × Audífonos Air Mini');
  expect(message).not.toMatch(/\$|reventa|inversión|ganancia/i);
  await builder.getByLabel('Restar Audífonos Air Mini').click();
  await expect(builder.locator('.empSummary')).not.toContainText('Air Mini');
  await builder.getByText('Limpiar selección').click();
  await expect(builder.getByText('Cotizar por WhatsApp')).toBeDisabled();
  await expect(page.locator('.cart b')).toHaveText('0');
});

test('banner principal y navegación sin desbordamiento horizontal', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.empBanner')).toContainText('Tu negocio comienza desde $25');
  await expect(page.locator('header .nav-item')).toHaveAttribute('href', '/emprendedores/');
  for (const width of [320, 375, 390, 760, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, `inicio ${width}px`).toBeLessThanOrEqual(width);
    await page.goto('/emprendedores/');
    await expect(page.locator('#paquetes')).toBeVisible();
    const empWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(empWidth, `emprendedores ${width}px`).toBeLessThanOrEqual(width);
    await page.goto('/');
  }
});

test('sin paquetes del CMS solo se puede cotizar la selección personalizada', async ({ page }) => {
  const { packages, ...legacy } = localCatalog;
  for (const catalog of [legacy, localCatalog]) {
    await page.route(firestoreRoute, route => respond(route, catalog));
    await page.reload();
    await expect(page.locator('#arma-tu-paquete')).toBeVisible();
    await expect(page.locator('.empCard')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('$25');
    await expect(page.locator('.empHero a').first()).toHaveAttribute('href', '#arma-tu-paquete');
  }
});

test('la ficha revalida precio, composición, pausa y retiro antes de cotizar', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', r => { if (r.url().startsWith('https://wa.me/')) sent.push(r.url()); });
  await page.click('[data-package="emprendedor"]');
  const pkg = structuredClone(illustrativePackages[1]);
  pkg.price = 3900;
  pkg.items[0].quantity = 4;
  let revision = 2;
  let packages = [pkg];
  await page.route(firestoreRoute, r => respond(r, { ...localCatalog, revision, packages }));
  await page.click('#empDialog .empWhatsapp');
  await expect(page.locator('#empDialog [role=alert]')).toContainText('en pausa');
  revision = 1;
  await page.click('#empDialog .empWhatsapp');
  await expect(page.locator('#empDialog [role=alert]')).toContainText('Cambió');
  await expect(page.locator('#empDialogTitle')).toContainText('$39.00');
  await expect(page.locator('#empDialog tbody tr').first().locator('td').first()).toHaveText('4');
  packages = [];
  await page.click('#empDialog .empWhatsapp');
  await expect(page.locator('#empDialogTitle')).toHaveText('Paquete no disponible');
  expect(sent).toHaveLength(0);
});
