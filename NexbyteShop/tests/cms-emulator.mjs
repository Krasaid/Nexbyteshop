import assert from 'node:assert/strict';
import { build, preview } from 'astro';
import { chromium, expect } from '@playwright/test';
import { resolve } from 'node:path';

const project = 'demo-nexbyteshop';
const firestoreHost = '127.0.0.1:8080';
const authHost = '127.0.0.1:9099';
const worker = 'https://worker.test';
const output = resolve('test-results/cms-emulator');

assert.equal(process.env.GCLOUD_PROJECT, project);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestoreHost);
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
const { admin, uid } = await import('../scripts/seed-emulator.mjs');
process.env.NEXBYTE_LOCAL_TEST = '1';
process.env.PUBLIC_CATALOG_SOURCE = 'emulator';
process.env.PUBLIC_FIREBASE_API_KEY = 'demo-key';
process.env.PUBLIC_R2_UPLOAD_URL = worker;
process.env.PUBLIC_R2_BASE = '';
const config = { outDir: output, logLevel: 'error', server: { host: '127.0.0.1' } };
await build(config);
const server = await preview(config);
const origin = 'http://127.0.0.1:' + server.port;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if ([firestoreHost, authHost].includes(url.host)) return route.continue();
    if (url.origin === origin) return route.continue();
    if (url.origin === worker && url.pathname === '/upload') {
      const body = request.postDataBuffer().toString('latin1');
      const name = body.match(/filename="([\w-]+\.webp)"/)?.[1];
      assert.ok(name && body.includes('WEBP'));
      assert.match(request.headers().authorization, /^Bearer /);
      return route.fulfill({ status: 201, json: { path: 'products/' + name } });
    }
    if (url.origin === worker) return route.fulfill({ path: 'public/img/product-0.webp' });
    return route.abort();
  });
  await page.goto(origin + '/admin/');
  await page.fill('input[name=email]', admin.email);
  await page.fill('input[name=password]', admin.password);
  await page.click('button[type=submit]');
  await expect(page.getByTestId('cms-product-air')).toBeVisible();
  await page.getByTestId('new-product-btn').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input').first().fill('Imagen demo');
  await dialog.locator('input[type=file]').setInputFiles('public/img/product-0.webp');
  await expect(dialog.getByLabel(/Ruta o URL/)).toHaveValue(/^r2:products\/[\w-]+\.webp$/);
  await dialog.getByLabel('Cerrar formulario').click();
  await page.getByTestId('publish-catalog-btn').click();
  await expect(page.getByTestId('cms-toast')).toContainText('sincronizado');

  const documents = `http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents`;
  const invalidCategory = documents + '/categories/999';
  const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  assert.ok((await fetch(invalidCategory, {
    method: 'PATCH', headers, body: JSON.stringify({ fields: { name: { stringValue: 'Sin icono' } } })
  })).ok);
  await page.getByLabel('Editar Audífonos Air Mini').click();
  await dialog.getByLabel('Compra (USD)').fill('7.25');
  await dialog.getByLabel('Venta (USD) *').fill('22.00');
  await expect(dialog).toContainText('$14.75');
  await dialog.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByTestId('cms-toast')).toContainText('Publicación pendiente');
  const privateProduct = await fetch(documents + '/products/air', { headers });
  assert.ok(privateProduct.ok);
  const { fields } = await privateProduct.json();
  assert.equal(Number(fields.price.integerValue), 2200);
  assert.equal(Number(fields.cost.integerValue), 725);
  const buyer = await browser.newPage();
  let sent = 0;
  await buyer.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.host === firestoreHost || url.origin === origin) return route.continue();
    if (url.hostname === 'wa.me') sent++;
    return route.abort();
  });
  await buyer.goto(origin);
  await buyer.click('[data-add="air"]');
  await buyer.click('#cart');
  await expect(buyer.locator('.checkout strong')).toHaveText('$19.99');
  await buyer.click('[data-quote]');
  await expect(buyer.locator('#panel [role=alert]')).toContainText('en pausa');
  assert.equal(sent, 0);
  await expect(page.getByTestId('cms-toast')).toHaveCount(0, { timeout: 7000 });
  await page.getByRole('button', { name: /^Stock/ }).click();
  await page.getByLabel('Sumar una unidad a Audífonos Air Mini').click();
  await expect(page.getByTestId('cms-toast')).toContainText('Publicación pendiente');
  await expect(page.getByText(/Revisión 2 pendiente/)).toBeVisible();
  assert.ok((await fetch(invalidCategory, { method: 'DELETE', headers })).ok);
  await page.getByRole('button', { name: 'Reintentar publicación' }).click();
  await expect(page.getByTestId('cms-toast')).toContainText('sincronizado');
  await expect(page.getByText(/Revisión [0-9]+ pendiente/)).toHaveCount(0);
  await buyer.click('[data-quote]');
  await expect(buyer.locator('#panel [role=alert]')).toContainText('Cambió');
  await expect(buyer.locator('.checkout strong')).toHaveText('$22.00');
  assert.equal(sent, 0);
  const catalog = await fetch(documents + '/catalogs/storefront');
  assert.ok(catalog.ok);
  const publicAir = (await catalog.json()).fields.products.arrayValue.values
    .map(item => item.mapValue.fields).find(item => item.id.stringValue === 'air');
  assert.equal(Number(publicAir.price.integerValue), 2200);
  assert.ok(!('cost' in publicAir) && !('stock' in publicAir));
  await buyer.close();
  console.log('Precio privado $22.00, público $19.99, cotización bloqueada. Tras sincronizar se exige revisión a $22.00.');
  const revoked = await fetch(documents + '/admins/' + uid, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { active: { booleanValue: false } } })
  });
  assert.ok(revoked.ok);
  await expect(page.getByTestId('admin-unauthorized')).toBeVisible();
  await expect(page.getByTestId('cms-product-air')).toHaveCount(0);
  await page.goto(origin);
  await expect(page.locator('article')).toHaveCount(10);
  console.log('OK · Auth y Firestore locales, conversión WebP, subida simulada, publicación, revocación y lectura pública.');
} finally {
  await browser.close();
  await server.stop();
}
