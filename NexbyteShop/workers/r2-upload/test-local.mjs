import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createSigner, baseClaims } from '../../tests/helpers/jwt.mjs';

const config = JSON.parse(readFileSync(new URL('wrangler.jsonc', import.meta.url), 'utf8'));
const origin = 'https://tienda.test';
const project = 'demo-nexbyteshop';
const site = 'https://r2-local.test';
const uid = 'test-admin';
const signer = createSigner('prueba-6b');
const token = signer.sign(baseClaims({ sub: uid, aud: project, iss: 'https://securetoken.google.com/' + project }));

test('el manifiesto del Worker conserva el destino y separa las credenciales', () => {
  assert.equal(config.vars.FIREBASE_PROJECT_ID, 'nexbyteshop-5e1a1');
  assert.deepEqual(config.r2_buckets, [{ binding: 'BUCKET', bucket_name: 'nexbyteshop' }]);
  assert.equal(config.main, 'src/index.js');
  assert.ok(config.compatibility_flags.includes('fetch_redirect_error'));
  assert.deepEqual(Object.keys(config.vars), ['FIREBASE_PROJECT_ID']);
});

test('workerd y R2 locales validan CORS, sesión, revocación y ciclo WebP desechable', async () => {
  let active = true;
  let redirect = false;
  const unexpected = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', cf: false,
    modules: [config.main, 'src/auth.js', 'src/webp.js'].map(path => ({ type: 'ESModule', path })),
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    r2Buckets: { BUCKET: 'nexbyte-6b-local' }, r2Persist: false,
    bindings: { ADMIN_UID: uid, ALLOWED_ORIGINS: origin, FIREBASE_PROJECT_ID: project, JWKS_URL: 'https://keys.test/jwks' },
    outboundService(request) {
      if (request.url === 'https://keys.test/jwks') return Response.json(signer.jwks);
      if (request.url === 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents/admins/' + uid
        && request.method === 'GET' && request.headers.get('Authorization') === 'Bearer ' + token) {
        if (redirect) return Response.redirect('https://otra.test/denegado');
        return Response.json({ fields: { active: { booleanValue: active } } });
      }
      unexpected.push(new URL(request.url).hostname);
      return new Response(null, { status: 403 });
    }
  }));
  try {
    const send = (method, headers, body) => mf.dispatchFetch(site + '/upload', { method, headers, body });
    const headers = { Origin: origin, Authorization: 'Bearer ' + token };
    const allowed = await send('OPTIONS', { Origin: origin, 'Access-Control-Request-Method': 'DELETE' });
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
    assert.match(allowed.headers.get('access-control-allow-methods'), /DELETE/);
    assert.equal((await send('OPTIONS', { Origin: 'https://otra.test' })).status, 403);
    assert.equal((await send('DELETE', { Origin: origin }, '{}')).status, 401);
    const bytes = readFileSync(new URL('../../public/img/product-0.webp', import.meta.url));
    const form = new FormData();
    form.append('archivo', new Blob([bytes], { type: 'image/webp' }), 'ensayo.webp');
    form.append('slug', 'prueba-6b');
    const request = new Request(site, { method: 'POST', body: form });
    const body = new Uint8Array(await request.arrayBuffer());
    const options = { ...headers, 'Content-Type': request.headers.get('content-type') };
    const path = 'products/prueba-6b.webp';
    const read = () => mf.dispatchFetch(site + '/' + path);
    assert.equal((await read()).status, 404);
    assert.equal((await send('POST', { ...options, Origin: 'https://otra.test' }, body)).status, 403);
    const upload = await send('POST', options, body);
    assert.equal(upload.status, 201, upload.ok ? undefined : await upload.clone().text());
    assert.deepEqual(await upload.json(), { path });
    assert.equal((await send('POST', options, body)).status, 409);
    const image = await read();
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/webp');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
    const remove = () => send('DELETE', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify({ path }));
    redirect = true;
    assert.equal((await remove()).status, 503);
    redirect = false;
    active = false;
    assert.equal((await remove()).status, 403);
    assert.equal((await read()).status, 200);
    active = true;
    assert.equal((await remove()).status, 204);
    assert.equal((await read()).status, 404);
    assert.deepEqual(unexpected, []);
  } finally {
    await mf.dispose();
  }
});
