/**
 * Genera `firebase.deploy.json` (ignorado en Git) a partir de `firebase.template.json`
 * y del HTML compilado en `dist/`. Sustituye `__CSP__` por la CSP real.
 *
 * En postbuild se lee la lista explícita de orígenes adicionales.
 */
import { loadEnv } from 'vite';
import { imageOrigin } from '../src/data/schema.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { R2_PUBLIC_BASE, WORKER_ORIGINS } from './public-hosts.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PAGES = ['dist/index.html', 'dist/admin/index.html', 'dist/emprendedores/index.html'];
const EXTERNAL_HOST = /https:\/\/[a-z0-9.-]+\.(?:workers\.dev|r2\.dev)/gi;

export function extractInlineScriptHashes(html) {
  const hashes = [];
  const seen = new Set();
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const typeValue = (type?.[1] ?? type?.[2] ?? type?.[3] ?? '').trim().toLowerCase();
    if (typeValue === 'application/ld+json') continue;
    const hash = 'sha256-' + createHash('sha256').update(body, 'utf8').digest('base64');
    if (!seen.has(hash)) {
      seen.add(hash);
      hashes.push(hash);
    }
  }
  return hashes;
}

export function originEnv(root = ROOT) {
  return loadEnv('production', root, 'NEXBYTE_WORKER_ORIGIN');
}

export function resolveWorkerOrigins(env = originEnv()) {
  const extra = String(env.NEXBYTE_WORKER_ORIGIN || '').split(',');
  return [...new Set([...WORKER_ORIGINS, ...extra].map(imageOrigin).filter(Boolean))];
}

export function buildCsp(hashes, workerOrigins) {
  const r2 = R2_PUBLIC_BASE;
  const workers = workerOrigins.join(' ');
  const withWorkers = workers ? ` ${workers}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.map(hash => `'${hash}'`).join(' ')} https://www.googletagmanager.com`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${r2}${withWorkers}`,
    "font-src 'self'",
    `connect-src 'self' https://*.googleapis.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com ${r2}${withWorkers}`,
    "frame-src 'self' https://*.firebaseapp.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}

export function findUnlistedHosts(distDir, allowedOrigins, warn = console.warn) {
  const allowed = new Set([R2_PUBLIC_BASE, ...allowedOrigins.map(imageOrigin)]);
  const files = [join(distDir, 'index.html'), join(distDir, 'admin', 'index.html')];
  const astroDir = join(distDir, '_astro');
  if (existsSync(astroDir)) {
    for (const name of readdirSync(astroDir)) {
      if (name.endsWith('.js') || name.endsWith('.html')) files.push(join(astroDir, name));
    }
  }
  const unlisted = new Set();
  for (const file of files) {
    if (!existsSync(file)) continue;
    const content = readFileSync(file, 'utf8');
    for (const [host] of content.matchAll(EXTERNAL_HOST)) {
      if (!allowed.has(host)) unlisted.add(host);
    }
  }
  for (const host of unlisted) {
    warn(`Aviso CSP: ${host} aparece en dist/ pero no está en scripts/public-hosts.mjs ni en NEXBYTE_WORKER_ORIGIN.`);
  }
  return [...unlisted];
}

export function generate({ root = ROOT, env = originEnv(root), warn = console.warn } = {}) {
  const templatePath = join(root, 'firebase.template.json');
  const templateText = readFileSync(templatePath, 'utf8');
  if (!templateText.includes('__CSP__')) throw new Error('firebase.template.json no contiene el marcador __CSP__.');

  const pagedHashes = [];
  const seen = new Set();
  for (const page of PAGES) {
    const file = join(root, page);
    if (!existsSync(file)) {
      if (page === 'dist/index.html') throw new Error(`Falta ${page}. Ejecuta npm run build antes de generar firebase.deploy.json.`);
      continue;
    }
    const hashes = extractInlineScriptHashes(readFileSync(file, 'utf8'));
    if (hashes.length === 0) throw new Error(`No se encontraron <script> en línea en ${page}.`);
    for (const hash of hashes) {
      if (!seen.has(hash)) {
        seen.add(hash);
        pagedHashes.push(hash);
      }
    }
  }

  const workerOrigins = resolveWorkerOrigins(env);
  findUnlistedHosts(join(root, 'dist'), workerOrigins, warn);
  const csp = buildCsp(pagedHashes, workerOrigins);
  const config = JSON.parse(templateText.replace('__CSP__', () => csp));
  const out = join(root, 'firebase.deploy.json');
  writeFileSync(out, JSON.stringify(config, null, 2) + '\n');
  return { out, csp, hashes: pagedHashes, workerOrigins };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { hashes } = generate();
    console.log(`firebase.deploy.json generado con ${hashes.length} hash(es) de script en línea.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
