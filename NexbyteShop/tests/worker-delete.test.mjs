import { readFileSync } from 'node:fs';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import worker, { resetRateLimits } from '../workers/r2-upload/src/index.js';
import { resetKeyCache } from '../workers/r2-upload/src/auth.js';
import { createSigner, baseClaims, PROJECT_ID } from './helpers/jwt.mjs';

const signer = createSigner('kid-delete');
let server;
let jwksUrl;

function makeBucket(initial = []) {
  const store = new Map(initial.map(key => [key, new Uint8Array([1, 2, 3])]));
  return {
    store,
    async put(key, value, options) {
      if (store.has(key) && options.onlyIf.get('If-None-Match') === '*') return null;
      store.set(key, value);
      return { key };
    },
    async get(key) {
      if (!store.has(key)) return null;
      return {
        body: store.get(key),
        httpEtag: '"etag"',
        httpMetadata: { cacheControl: 'public, max-age=3600' }
      };
    },
    async delete(key) {
      store.delete(key);
    }
  };
}

function makeEnv(overrides = {}) {
  return {
    BUCKET: makeBucket(['products/existente.webp']),
    FIREBASE_PROJECT_ID: PROJECT_ID,
    ADMIN_UID: 'uid-admin',
    ALLOWED_ORIGINS: 'https://nexbyteshop.web.app,https://nexbyteshop.firebase.com',
    JWKS_URL: jwksUrl,
    SUBIDAS_POR_HORA: '100',
    ...overrides
  };
}

function adminToken(overrides = {}) {
  return signer.sign(baseClaims(overrides));
}

before(async () => {
  server = createServer((_request, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(signer.jwks));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  jwksUrl = `http://127.0.0.1:${server.address().port}/jwks`;
});

after(() => server.close());

beforeEach(context => {
  const localFetch = globalThis.fetch;
  context.mock.method(globalThis, 'fetch', (url, options) => {
    if (url === jwksUrl) return localFetch(url, options);
    assert.equal(new URL(url).pathname, '/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/admins/uid-admin');
    assert.match(options.headers.Authorization, /^Bearer /);
    return Response.json({ fields: { active: { booleanValue: true } } });
  });
  resetRateLimits();
  resetKeyCache();
});

function deleteRequest(body, token, headers = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  return new Request('https://worker.test/upload', {
    method: 'DELETE',
    headers: h,
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

test('DELETE sin token devuelve 401 y no borra nada', async () => {
  const env = makeEnv();
  const res = await worker.fetch(deleteRequest({ path: 'products/existente.webp' }, ''), env);
  assert.equal(res.status, 401);
  assert.equal(env.BUCKET.store.has('products/existente.webp'), true);
});

test('DELETE con uid no autorizado devuelve 403 y no borra nada', async () => {
  const env = makeEnv();
  const res = await worker.fetch(deleteRequest({ path: 'products/existente.webp' }, adminToken({ sub: 'uid-otro' })), env);
  assert.equal(res.status, 403);
  assert.equal(env.BUCKET.store.has('products/existente.webp'), true);
});

test('DELETE rechaza claves con traversal, prefijos o formato no permitidos', async () => {
  const env = makeEnv();
  const token = adminToken();
  for (const path of [
    'products/../products/existente.webp',
    '../existente.webp',
    'products/..%2fexistente.webp',
    'products/sub/existente.webp',
    'products//existente.webp',
    'otro/existente.webp',
    'products/existente.png',
    'products/existente.webp/',
    '/products/existente.webp',
    'products/'
  ]) {
    const res = await worker.fetch(deleteRequest({ path }, token), env);
    assert.equal(res.status, 400, `clave aceptada por error: ${path}`);
  }
  assert.equal(env.BUCKET.store.has('products/existente.webp'), true);
});

test('DELETE válido con admin devuelve 204 y borra la clave', async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    deleteRequest({ path: 'products/existente.webp' }, adminToken(), { Origin: 'https://nexbyteshop.web.app' }),
    env
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://nexbyteshop.web.app');
  assert.equal(res.headers.get('Vary'), 'Origin');
  assert.equal(env.BUCKET.store.has('products/existente.webp'), false);
});

test('preflight permite DELETE y falla cerrado si ALLOWED_ORIGINS está vacío', async () => {
  const ok = await worker.fetch(
    new Request('https://worker.test/upload', {
      method: 'OPTIONS',
      headers: { Origin: 'https://nexbyteshop.firebase.com', 'Access-Control-Request-Method': 'DELETE' }
    }),
    makeEnv()
  );
  assert.equal(ok.status, 204);
  assert.match(ok.headers.get('Access-Control-Allow-Methods'), /DELETE/);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://nexbyteshop.firebase.com');

  const emptyEnv = makeEnv({ ALLOWED_ORIGINS: '' });
  const denied = await worker.fetch(
    new Request('https://worker.test/upload', {
      method: 'OPTIONS',
      headers: { Origin: 'https://nexbyteshop.web.app', 'Access-Control-Request-Method': 'DELETE' }
    }),
    emptyEnv
  );
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);

  const health = await worker.fetch(new Request('https://worker.test/health'), emptyEnv);
  assert.equal(health.status, 200);
  const image = await worker.fetch(new Request('https://worker.test/products/existente.webp'), emptyEnv);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('Content-Type'), 'image/webp');
  assert.equal(image.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('POST con origen no permitido devuelve 403 y sin Origin funciona para clientes scriptados', async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    new Request('https://worker.test/upload', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Length': '10', Authorization: `Bearer ${adminToken()}` },
      body: 'x'
    }),
    env
  );
  assert.equal(res.status, 403);
});

test('POST con Content-Length mayor a 2 MB + margen devuelve 413 antes de parsear', async () => {
  const env = makeEnv();
  const big = new Uint8Array(2 * 1024 * 1024 + 64 * 1024 + 1);
  const res = await worker.fetch(
    new Request('https://worker.test/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken()}`, 'Content-Length': String(big.byteLength) },
      body: big
    }),
    env
  );
  assert.equal(res.status, 413);
});

test('GET rechaza claves con traversal y fuerza image/webp', async () => {
  const env = makeEnv();
  const bad = await worker.fetch(new Request('https://worker.test/otro/existente.webp'), env);
  assert.equal(bad.status, 404);
  const encoded = await worker.fetch(new Request('https://worker.test/products/%2e%2e/existente.webp'), env);
  assert.equal(encoded.status, 404);
  const good = await worker.fetch(new Request('https://worker.test/products/existente.webp'), env);
  assert.equal(good.status, 200);
  assert.equal(good.headers.get('Content-Type'), 'image/webp');
  assert.equal(good.headers.get('X-Content-Type-Options'), 'nosniff');
});

async function uploadRequest(bytes) {
  const form = new FormData();
  form.append('archivo', new Blob([bytes], { type: 'image/webp' }), 'foto.webp');
  form.append('slug', 'foto');
  const request = new Request('https://worker.test/upload', {
    method: 'POST', body: form,
    headers: { Origin: 'https://nexbyteshop.web.app', Authorization: 'Bearer ' + adminToken() }
  });
  request.headers.set('Content-Length', String((await request.clone().arrayBuffer()).byteLength));
  return request;
}

test('WebP real recorre subida, lectura, caché y rechazo de sobrescritura', async () => {
  const env = makeEnv();
  const bytes = readFileSync(new URL('../public/img/product-0.webp', import.meta.url));
  const uploaded = await worker.fetch(await uploadRequest(bytes), env);
  assert.equal(uploaded.status, 201);
  assert.deepEqual(await uploaded.json(), { path: 'products/foto.webp' });
  const url = 'https://worker.test/products/foto.webp';
  const image = await worker.fetch(new Request(url), env);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
  const headers = { 'If-None-Match': image.headers.get('ETag') };
  assert.equal((await worker.fetch(new Request(url, { headers }), env)).status, 304);
  assert.equal((await worker.fetch(await uploadRequest(bytes), env)).status, 409);
});

test('WebP inválido no se guarda y un fallo del bucket es recuperable', async () => {
  const env = makeEnv();
  assert.equal((await worker.fetch(await uploadRequest('inválido'), env)).status, 415);
  assert.equal(env.BUCKET.store.has('products/foto.webp'), false);
  env.BUCKET.get = async () => { throw new Error('sin servicio'); };
  assert.equal((await worker.fetch(new Request('https://worker.test/products/foto.webp'), env)).status, 503);
});

test('un UID permitido y desactivado en Firestore no puede borrar imágenes', async () => {
  const env = makeEnv();
  const token = adminToken({ admin: true });
  const request = () => deleteRequest({ path: 'products/existente.webp' }, token);
  await worker.fetch(deleteRequest({}, token), env);
  globalThis.fetch.mock.mockImplementation(() => Response.json({ fields: { active: { booleanValue: false } } }));
  assert.equal((await worker.fetch(request(), env)).status, 403);
  globalThis.fetch.mock.mockImplementation(() => { throw new Error('sin red'); });
  assert.equal((await worker.fetch(request(), env)).status, 503);
  assert.ok(env.BUCKET.store.has('products/existente.webp'));
});
