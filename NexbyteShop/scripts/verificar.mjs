import { checkBuildEnv } from './build-env.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { imageOrigin, parseCatalog } from '../src/data/schema.ts';
import { localCatalog, storeInfo } from '../src/data/catalogo.ts';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { R2_PUBLIC_BASE } from './public-hosts.mjs';
import { extractInlineScriptHashes, resolveWorkerOrigins } from './build-firebase-config.mjs';
import { loadEnv } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const expectedKey = checkBuildEnv(root);
function read(path) {
  const data = readFileSync(join(root, path));
  assert(data.length > 0, 'Archivo vacío: ' + path);
  return data;
}

const images = readdirSync(join(root, 'public/img')).filter(name => name.endsWith('.webp')).map(name => name.slice(0, -5));
const { products, featured } = parseCatalog(localCatalog, new Set(images));
const { hosting } = JSON.parse(read('firebase.json'));
const { projects, targets } = JSON.parse(read('.firebaserc'));
assert.equal(hosting.public, 'dist');
assert.equal(projects.default, 'nexbyteshop-5e1a1');
assert.equal(hosting.target, 'tienda');
const sites = targets[projects.default]?.hosting?.[hosting.target];
assert.deepEqual(sites, ['nexbyteshop'], 'Revisa el destino de Hosting en .firebaserc');
const html = read('dist/index.html').toString();
for (const asset of ['logo.svg', 'inter.woff2']) {
  assert.deepEqual(read('dist/' + asset), read('public/' + asset));
  assert(html.includes('/' + asset), 'Falta la referencia a ' + asset);
}
const bundles = [...html.matchAll(/(?:href|component-url|renderer-url)="(\/_astro\/[^"]+)"/g)];
for (const [, path] of bundles) read('dist' + path);
assert(bundles.some(([, path]) => path.endsWith('.js')), 'Falta la isla de React');
assert.match(html, /data-catalog-loading/);
const home = `https://${sites[0]}.web.app/`;
assert(html.includes(`rel="canonical" href="${home}"`));
assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
assert(read('dist/robots.txt').toString().includes(home + 'sitemap.xml'));
const sitemap = read('dist/sitemap.xml').toString();
assert(sitemap.includes('<loc>' + home + '</loc>'));
assert(sitemap.includes('<loc>' + home + 'emprendedores/</loc>'));
assert(!sitemap.includes('/admin'));
const emprendedoresHtml = read('dist/emprendedores/index.html').toString();
assert(emprendedoresHtml.includes(`rel="canonical" href="${home}emprendedores/"`));
assert.equal((emprendedoresHtml.match(/<h1\b/g) ?? []).length, 1);
const website = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
assert.equal(website.url, home);
assert.equal(website['@type'], 'WebSite');
assert.doesNotMatch(html, /<article\b|data-add=|data-quote|id="heroImg"/);
assert.match(storeInfo.phone, /^[1-9][0-9]{7,14}$/);
for (const url of Object.values(storeInfo.social)) {
  if (url) assert.equal(new URL(url).protocol, 'https:');
}
for (const { id, img } of products) {
  // Las imágenes locales se validan byte a byte; las remotas (https/r2:) las sirve R2.
  const local = !img.startsWith('https://') && !img.startsWith('/') && !img.startsWith('r2:');
  if (local) {
    const photo = read('public/img/' + img + '.webp');
    assert.deepEqual(read('dist/img/' + img + '.webp'), photo);
    assert.equal(photo.toString('ascii', 8, 12), 'WEBP', 'Imagen WebP no válida: ' + img);
  }
  assert(!html.includes('data-detail="' + id + '"'));
}
assert(featured.length > 0, 'Agrega al menos un producto destacado');
const adminHtml = read('dist/admin/index.html').toString();
assert(adminHtml.includes('noindex'), 'Falta meta noindex en /admin');
const adminBundles = [...adminHtml.matchAll(/(?:href|component-url|renderer-url)="(\/_astro\/[^"]+)"/g)];
for (const [, path] of adminBundles) read('dist' + path);
const generatedScripts = readdirSync(join(root, 'dist/_astro')).filter(name => name.endsWith('.js'));
for (const file of generatedScripts) {
  assert.doesNotMatch(read('dist/_astro/' + file).toString(), /\bwholesale\b|KOUSEN-CAR|BAIQIYA-SPORT/,
    'Hay referencias a la lista de precios privada en ' + file);
}
assert(generatedScripts.some(file => read('dist/_astro/' + file).toString().includes(expectedKey)),
  'El paquete generado no contiene la clave de Firebase configurada.');
assert(adminBundles.some(([, path]) => path.endsWith('.js')), 'Falta la isla de React en /admin');

assert(existsSync(join(root, 'firebase.deploy.json')), 'Falta firebase.deploy.json. Ejecuta npm run build (postbuild lo genera).');
const deploy = JSON.parse(read('firebase.deploy.json'));
assert.equal(deploy.hosting?.public, 'dist');
assert.equal(deploy.hosting?.target, 'tienda');
assert.equal(deploy.firestore?.rules, 'firestore.rules', 'firebase.deploy.json debe conservar firestore');
assert(deploy.emulators?.firestore, 'firebase.deploy.json debe conservar emulators');
read('firestore.rules');

const deployHeaders = new Map();
for (const entry of deploy.hosting.headers ?? []) {
  for (const header of entry.headers ?? []) deployHeaders.set(header.key.toLowerCase(), header.value);
}
assert.equal(deployHeaders.get('x-content-type-options'), 'nosniff');
assert.equal(deployHeaders.get('x-frame-options'), 'DENY');
assert.equal(deployHeaders.get('referrer-policy'), 'strict-origin-when-cross-origin');
assert.match(deployHeaders.get('permissions-policy') ?? '', /camera=\(\)/);
assert.match(deployHeaders.get('strict-transport-security') ?? '', /^max-age=\d+$/);
assert.equal(deployHeaders.get('cross-origin-opener-policy'), 'same-origin');
assert.match(deployHeaders.get('content-security-policy') ?? '', /frame-ancestors 'none'/);

const csp = deployHeaders.get('content-security-policy-report-only') ?? '';
assert(csp && !csp.includes('__CSP__'), 'CSP sin resolver en firebase.deploy.json');
assert(!csp.includes('*') || !/script-src[^;]*\*/.test(csp), 'script-src no debe usar comodines');
assert(!csp.includes("'unsafe-eval'"), "La CSP no debe permitir 'unsafe-eval'");
const expectedHashes = new Set([
  ...extractInlineScriptHashes(html),
  ...extractInlineScriptHashes(adminHtml),
  ...extractInlineScriptHashes(emprendedoresHtml)
]);
const cspHashes = new Set([...csp.matchAll(/'sha256-[A-Za-z0-9+/=]+'/g)].map(m => m[0].slice(1, -1)));
assert.deepEqual([...cspHashes].sort(), [...expectedHashes].sort(), 'Los hashes de la CSP no coinciden con los <script> en línea de dist/');
const scriptSrc = csp.split(';').map(d => d.trim()).find(d => d.startsWith('script-src ')) ?? '';
const allowedScriptTokens = new Set(["'self'", 'https://www.googletagmanager.com', ...[...expectedHashes].map(hash => `'${hash}'`)]);
for (const token of scriptSrc.split(/\s+/).slice(1)) {
  assert(allowedScriptTokens.has(token), 'Origen de script inesperado en la CSP: ' + token);
}
const allowedHosts = new Set([R2_PUBLIC_BASE, ...resolveWorkerOrigins()]);
const imageEnv = loadEnv('production', root, 'PUBLIC_R2_');
for (const key of ['PUBLIC_R2_UPLOAD_URL', 'PUBLIC_R2_BASE']) {
  if (!imageEnv[key]) continue;
  const origin = imageOrigin(imageEnv[key]);
  assert(origin, key + ' requiere un origen HTTPS sin ruta ni credenciales.');
  assert(allowedHosts.has(origin) && csp.includes(origin), key + ' requiere un origen aprobado en la CSP.');
}
if (!imageEnv.PUBLIC_R2_UPLOAD_URL) console.warn('R2 sin URL de subida. El CMS permite usar imágenes existentes.');
for (const [host] of csp.matchAll(/https:\/\/[a-z0-9.-]+\.(?:workers\.dev|r2\.dev)/gi)) {
  if (!allowedHosts.has(host)) assert.fail('Host externo no listado en la CSP: ' + host);
}

console.log('Configuración de despliegue verificada: cabeceras base, CSP con ' + cspHashes.size + ' hash(es) y bloques firestore/emulators.');
console.log('HTML sin productos. Datos de prueba validados: ' + products.length + ' productos y ' + featured.length + ' destacados.');
console.log('Proyecto configurado: ' + projects.default + '. Destino: ' + sites[0] + '.web.app');
