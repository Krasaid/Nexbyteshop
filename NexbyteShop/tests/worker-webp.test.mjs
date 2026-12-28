import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidWebp, parseWebp, MAX_DIMENSION } from '../workers/r2-upload/src/webp.js';
import worker from '../workers/r2-upload/src/index.js';

function ascii(text) {
  return Uint8Array.from([...text].map(ch => ch.charCodeAt(0)));
}

function riff(chunk, body) {
  const out = new Uint8Array(20 + body.length);
  out.set(ascii('RIFF'), 0);
  out.set([0, 0, 0, 0], 4);
  out.set(ascii('WEBP'), 8);
  out.set(ascii(chunk), 12);
  const size = body.length;
  out.set([size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, (size >> 24) & 0xff], 16);
  out.set(body, 20);
  return out;
}

function vp8(width, height) {
  const body = new Uint8Array(10);
  body.set([0x9d, 0x01, 0x2a], 3);
  body.set([width & 0xff, (width >> 8) & 0xff], 6);
  body.set([height & 0xff, (height >> 8) & 0xff], 8);
  return riff('VP8 ', body);
}

function vp8l(width, height) {
  const body = new Uint8Array(5);
  body[0] = 0x2f;
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  body.set([bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff], 1);
  return riff('VP8L', body);
}

function vp8x(width, height) {
  const body = new Uint8Array(10);
  const w = width - 1;
  const h = height - 1;
  body.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 4);
  body.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 7);
  return riff('VP8X', body);
}

test('parsea VP8, VP8L y VP8X con sus dimensiones', () => {
  assert.deepEqual(parseWebp(vp8(320, 240)), { width: 320, height: 240 });
  assert.deepEqual(parseWebp(vp8l(1600, 900)), { width: 1600, height: 900 });
  assert.deepEqual(parseWebp(vp8x(100, 50)), { width: 100, height: 50 });
  assert.equal(isValidWebp(vp8(320, 240)), true);
  assert.equal(isValidWebp(vp8l(1600, 900)), true);
  assert.equal(isValidWebp(vp8x(4096, 4096)), true);
});

test('rechaza dimensiones por encima del tope', () => {
  assert.equal(isValidWebp(vp8(MAX_DIMENSION + 1, 100)), false);
  assert.equal(isValidWebp(vp8l(100, MAX_DIMENSION + 1)), false);
  assert.equal(isValidWebp(vp8x(MAX_DIMENSION + 1, MAX_DIMENSION + 1)), false);
});

test('rechaza no-WebP, bytes truncados y firmas inválidas', () => {
  assert.equal(parseWebp(new Uint8Array([1, 2, 3])), null);
  assert.equal(parseWebp(ascii('RIFFxxxxWEBP')), null);
  assert.equal(parseWebp(new Uint8Array(40)), null);
  const truncated = vp8(100, 100).slice(0, 24);
  assert.equal(parseWebp(truncated), null);
  const badStart = vp8(100, 100);
  badStart[23] = 0;
  assert.equal(isValidWebp(badStart), false);
  const badL = vp8l(100, 100);
  badL[20] = 0;
  assert.equal(parseWebp(badL), null);
  const unknownChunk = riff('ABCD', new Uint8Array(10));
  assert.equal(parseWebp(unknownChunk), null);
});

test('POST /upload sin Content-Length devuelve 411 sin consumir el cuerpo', async () => {
  const req = new Request('https://worker.test/upload', { method: 'POST', body: 'x' });
  assert.equal(req.headers.get('content-length'), null);
  const res = await worker.fetch(req, { ALLOWED_ORIGINS: '', ADMIN_UID: 'uid-admin' });
  assert.equal(res.status, 411);
  assert.deepEqual(await res.json(), { error: 'Falta Content-Length.' });
});
