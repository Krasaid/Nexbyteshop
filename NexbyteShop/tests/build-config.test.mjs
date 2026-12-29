import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractInlineScriptHashes,
  buildCsp,
  resolveWorkerOrigins,
  findUnlistedHosts,
  generate
} from '../scripts/build-firebase-config.mjs';
import { R2_PUBLIC_BASE, WORKER_ORIGINS } from '../scripts/public-hosts.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

test('hashea solo <script> en línea y excluye src y application/ld+json', () => {
  const html = [
    '<script src="/_astro/app.js"></script>',
    '<script type="application/ld+json">{"@type":"Product"}</script>',
    '<script>console.log("uno")</script>',
    '<script type="module">console.log("dos")</script>',
    '<script>console.log("uno")</script>'
  ].join('\n');
  const hashes = extractInlineScriptHashes(html);
  assert.equal(hashes.length, 2);
  assert(hashes.every(hash => hash.startsWith('sha256-')));
});

test('une y deduplica hashes entre index.html y admin/index.html', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexbyte-buildcfg-'));
  try {
    copyFileSync(join(repoRoot, 'firebase.template.json'), join(dir, 'firebase.template.json'));
    mkdirSync(join(dir, 'dist', 'admin'), { recursive: true });
    const shared = '<script>console.log("comun")</script>';
    writeFileSync(
      join(dir, 'dist', 'index.html'),
      `${shared}<script>console.log("tienda")</script><script src="/_astro/tienda.js"></script>`
    );
    writeFileSync(
      join(dir, 'dist', 'admin', 'index.html'),
      `${shared}<script>console.log("admin")</script><script type="application/ld+json">{"a":1}</script>`
    );
    const warnings = [];
    const result = generate({ root: dir, env: {}, warn: message => warnings.push(message) });
    assert.equal(result.hashes.length, 3);
    const config = JSON.parse(readFileSync(result.out, 'utf8'));
    const headers = config.hosting.headers.flatMap(entry => entry.headers);
    const csp = headers.find(header => header.key === 'Content-Security-Policy-Report-Only').value;
    assert.equal((csp.match(/sha256-/g) || []).length, 3);
    for (const hash of result.hashes) assert(csp.includes(`'${hash}'`));
    assert(!csp.includes('__CSP__'));
    assert.equal(config.hosting.public, 'dist');
    assert.equal(config.firestore.rules, 'firestore.rules');
    assert(config.emulators.firestore);
    assert.equal(headers.find(header => header.key === 'Cross-Origin-Opener-Policy').value, 'same-origin');
    const enforced = headers.find(header => header.key === 'Content-Security-Policy').value;
    assert.match(enforced, /object-src 'none'/);
    assert.match(enforced, /frame-ancestors 'none'/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('generate falla con mensaje claro cuando falta dist/', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexbyte-buildcfg-'));
  try {
    copyFileSync(join(repoRoot, 'firebase.template.json'), join(dir, 'firebase.template.json'));
    assert.throws(() => generate({ root: dir, env: {}, warn: () => {} }), /Falta dist\/index\.html/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('la CSP usa solo la lista explícita y el host R2 de public-hosts.mjs', () => {
  const csp = buildCsp(['sha256-abc'], ['https://nexbyteshop-r2-upload.ejemplo.workers.dev']);
  assert(csp.includes(R2_PUBLIC_BASE));
  assert(csp.includes('https://nexbyteshop-r2-upload.ejemplo.workers.dev'));
  assert(csp.includes("script-src 'self' 'sha256-abc' https://www.googletagmanager.com"));
  assert(csp.includes("frame-ancestors 'none'"));
  assert.deepEqual(resolveWorkerOrigins({ NEXBYTE_WORKER_ORIGIN: 'https://a.workers.dev/,https://*.workers.dev' }), [
    ...WORKER_ORIGINS,
    'https://a.workers.dev'
  ]);
});

test('findUnlistedHosts advierte de workers.dev/r2.dev hallados en dist sin añadirlos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexbyte-buildcfg-'));
  try {
    mkdirSync(join(dir, '_astro'), { recursive: true });
    writeFileSync(
      join(dir, 'index.html'),
      `<script>const u="https://otro.workers.dev";const r="${R2_PUBLIC_BASE}"</script>`
    );
    const warnings = [];
    const unlisted = findUnlistedHosts(dir, [], message => warnings.push(message));
    assert.deepEqual(unlisted, ['https://otro.workers.dev']);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /https:\/\/otro\.workers\.dev/);
    assert.deepEqual(findUnlistedHosts(dir, ['https://otro.workers.dev'], () => {}), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('la lista de orígenes de CSP descarta credenciales, rutas y directivas ajenas', () => {
  const origins = resolveWorkerOrigins({
    NEXBYTE_WORKER_ORIGIN: 'https://correcto.example/,http://inseguro.example,https://user@privado.example,https://ruta.example/upload,https://malo.example; script-src *'
  });
  assert.deepEqual(origins, [...WORKER_ORIGINS, 'https://correcto.example']);
});

test('Firebase exige una clave web en producción y aísla la integración local', async () => {
  const { validateBuildEnv } = await import('../scripts/build-env.mjs');
  for (const key of [undefined, '', '   ', 'demo-local-no-produccion', 'demo-key', 'AIzaDemo' + 'x'.repeat(31)]) {
    assert.throws(() => validateBuildEnv({ PUBLIC_FIREBASE_API_KEY: key }), /PUBLIC_FIREBASE_API_KEY/);
  }
  const production = { PUBLIC_FIREBASE_API_KEY: 'AIza' + 'x'.repeat(35) };
  validateBuildEnv(production);
  assert.throws(() => validateBuildEnv({ ...production, PUBLIC_CATALOG_SOURCE: 'emulator' }));
  const demo = { PUBLIC_CATALOG_SOURCE: 'emulator', PUBLIC_FIREBASE_API_KEY: 'demo-key' };
  assert.throws(() => validateBuildEnv(demo));
  validateBuildEnv(demo, true);
});

test('la versión de SVGO instalada optimiza SVG con selectores y estilos', async () => {
  const { optimize } = await import('svgo');
  const { data } = optimize('<svg xmlns="http://www.w3.org/2000/svg"><style>g > .a{fill:red}</style><g><path class="a" d="M0 0L5 5"/></g></svg>');
  assert.match(data, /<path/);
  assert.match(data, /red|#f00/);
});

test('preflight rechaza destinos incorrectos, orígenes de desarrollo y secretos públicos', async () => {
  const { problems } = await import('../scripts/preflight.mjs');
  const json = path => JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
  const rc = json('.firebaserc');
  const worker = json('workers/r2-upload/wrangler.jsonc');
  const template = json('firebase.template.json');
  const env = {
    PUBLIC_FIREBASE_API_KEY: 'AIza' + 'x'.repeat(35), ADMIN_UID: 'fixture',
    PUBLIC_R2_UPLOAD_URL: 'https://worker.example.org', NEXBYTE_WORKER_ORIGIN: 'https://worker.example.org',
    ALLOWED_ORIGINS: 'https://nexbyteshop.web.app'
  };
  assert.deepEqual(problems(env, rc, worker, template), []);
  for (const patch of [{ PUBLIC_R2_UPLOAD_URL: '' }, { PUBLIC_R2_BASE: 'https://bucket.r2.dev' },
    { ADMIN_UID: '' }, { ALLOWED_ORIGINS: '*' }, { PUBLIC_SECRET: 'bad' }, { NEXBYTE_LOCAL_TEST: '1' },
    { PUBLIC_FIREBASE_API_KEY: 'demo-key' }, { NEXBYTE_WORKER_ORIGIN: '' }]) {
    assert.ok(problems({ ...env, ...patch }, rc, worker, template).length);
  }
  assert.ok(problems(env, {}, worker, template).length);
  assert.ok(problems(env, rc, {}, template).length);
});

test('preflight lee la configuración privada local y la CSP recibe solo el origen explícito', async () => {
  const { loadPreflightEnv, problems } = await import('../scripts/preflight.mjs');
  const { originEnv } = await import('../scripts/build-firebase-config.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'nex-preflight-'));
  const json = path => JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
  const config = [json('.firebaserc'), json('workers/r2-upload/wrangler.jsonc'), json('firebase.template.json')];
  const keys = ['ADMIN_UID', 'ALLOWED_ORIGINS', 'PUBLIC_R2_BASE', 'NEXBYTE_WORKER_ORIGIN', 'PUBLIC_R2_UPLOAD_URL', 'PUBLIC_FIREBASE_API_KEY'];
  const saved = new Map(keys.map(k => [k, process.env[k]]));
  try {
    for (const k of keys) delete process.env[k];
    writeFileSync(join(dir, '.env.production.local'), [
      'ADMIN_UID=fixture', 'ALLOWED_ORIGINS=https://nexbyteshop.web.app',
      'PUBLIC_R2_BASE=https://img.example.org', 'PUBLIC_R2_UPLOAD_URL=https://worker.example.org',
      'NEXBYTE_WORKER_ORIGIN=https://img.example.org,https://worker.example.org',
      'PUBLIC_FIREBASE_API_KEY=AIza' + 'x'.repeat(35)
    ].join('\n'));
    const env = loadPreflightEnv(dir);
    assert.deepEqual(problems(env, ...config), []);
    const origins = originEnv(dir);
    assert.ok(!('ADMIN_UID' in origins) && !('ALLOWED_ORIGINS' in origins));
    assert.ok(resolveWorkerOrigins(origins).includes('https://img.example.org'));
    assert.ok(problems({ ...env, PUBLIC_R2_BASE: 'https://pub.r2.dev',
      NEXBYTE_WORKER_ORIGIN: env.NEXBYTE_WORKER_ORIGIN + ',https://pub.r2.dev' }, ...config)
      .some(e => e.startsWith('PUBLIC_R2_BASE')));
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('solo el origen público exacto admite la excepción explícita de lectura y emite advertencia', async () => {
  const { loadPreflightEnv, problems } = await import('../scripts/preflight.mjs');
  const config = ['.firebaserc', 'workers/r2-upload/wrangler.jsonc', 'firebase.template.json']
    .map(path => JSON.parse(readFileSync(join(repoRoot, path), 'utf8')));
  const dir = mkdtempSync(join(tmpdir(), 'nex-r2-'));
  try {
    writeFileSync(join(dir, '.env.production.local'), 'NEXBYTE_ALLOW_R2_DEV=1\n');
    const env = {
      PUBLIC_FIREBASE_API_KEY: 'AIza' + 'x'.repeat(35), ADMIN_UID: 'fixture',
      ALLOWED_ORIGINS: 'https://nexbyteshop.web.app', PUBLIC_R2_UPLOAD_URL: WORKER_ORIGINS[0],
      PUBLIC_R2_BASE: R2_PUBLIC_BASE, NEXBYTE_ALLOW_R2_DEV: loadPreflightEnv(dir).NEXBYTE_ALLOW_R2_DEV
    };
    const warnings = [];
    const check = patch => problems({ ...env, ...patch }, ...config, msg => warnings.push(msg));
    assert.deepEqual(check({}), []);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /ADVERTENCIA.*r2\.dev/);
    for (const patch of [
      { NEXBYTE_ALLOW_R2_DEV: undefined }, { NEXBYTE_ALLOW_R2_DEV: 'true' },
      { PUBLIC_R2_BASE: 'https://otro.r2.dev' }, { PUBLIC_R2_BASE: R2_PUBLIC_BASE + '/ruta' },
      { PUBLIC_R2_UPLOAD_URL: R2_PUBLIC_BASE }, { NEXBYTE_WORKER_ORIGIN: 'https://otro.r2.dev' },
      { ADMIN_UID: '' }, { ALLOWED_ORIGINS: '*' }
    ]) assert.ok(check(patch).length);
    const csp = buildCsp([], WORKER_ORIGINS);
    assert.ok(csp.split(';').find(d => d.trim().startsWith('img-src ')).split(' ').includes(R2_PUBLIC_BASE));
    assert.ok(!csp.includes('*.r2.dev'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
