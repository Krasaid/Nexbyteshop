/**
 * Worker de subida de imágenes a Cloudflare R2 para el CMS de NexbyteShop.
 *
 *   POST /upload  (Authorization: Bearer <ID token de Firebase>)
 *     form-data: archivo (WebP, <= 2 MB), prefijo ("products" | "img"), slug
 *     -> 201 { path: "products/<slug>.webp" }
 *   DELETE /upload  (Authorization: Bearer <ID token de Firebase>)
 *     JSON { path: "products/<slug>.webp" } -> 204
 *   GET /<clave>  sirve el objeto del bucket (lectura pública de respaldo)
 *   GET /health   comprobación de vida
 *
 * Variables: FIREBASE_PROJECT_ID, ALLOWED_ORIGINS (lista exacta separada por comas),
 *            JWKS_URL (opcional), SUBIDAS_POR_HORA (opcional, por defecto 60).
 * Secretos:  ADMIN_UID (UID de Firebase Auth del administrador, o lista separada por comas).
 */
import { verifyFirebaseToken } from './auth.js';
import { isValidWebp, MAX_DIMENSION } from './webp.js';

export { verifyFirebaseToken };

const MAX_BYTES = 2 * 1024 * 1024;
const MULTIPART_MARGIN = 64 * 1024;
const ALLOWED_PREFIXES = new Set(['products', 'img']);
const SLUG = /^[a-zA-Z0-9_-]{1,100}$/;
const KEY = /^(products|img)\/[a-zA-Z0-9_-]{1,100}\.webp$/;
const DEFAULT_RATE_LIMIT = 60;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_LIMIT = 300;
const UID_WINDOW_MS = 60 * 60 * 1000;

const buckets = new Map();

export function resetRateLimits() {
  buckets.clear();
}

function hit(bucket, id, limit, windowMs, now = Date.now()) {
  for (const [k, v] of buckets) {
    if (v.resetAt <= now) buckets.delete(k);
  }
  const key = `${bucket}:${id}`;
  let entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }
  if (entry.count >= limit) return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  entry.count += 1;
  return { allowed: true, retryAfter: 0 };
}

function getAllowedOrigins(env) {
  const result = [];
  let rejected = false;
  for (const part of String(env.ALLOWED_ORIGINS || '').split(',')) {
    const value = part.trim().replace(/\/+$/, '');
    if (!value) continue;
    if (value.includes('*')) {
      rejected = true;
      continue;
    }
    if (!result.includes(value)) result.push(value);
  }
  if (rejected) console.error('ALLOWED_ORIGINS contiene comodines; esas entradas se ignoran.');
  return result;
}

function corsHeaders(origin, allowed) {
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin'
  };
}

const baseHeaders = { 'X-Content-Type-Options': 'nosniff' };

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...baseHeaders, ...extra }
  });
}

function bearer(request) {
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

async function authenticate(request, env) {
  const token = bearer(request);
  if (!token) return { error: json(401, { error: 'Falta el token de sesión.' }) };
  if (!env.ADMIN_UID) return { error: json(500, { error: 'El Worker no tiene ADMIN_UID configurado.' }) };
  let user;
  try {
    user = await verifyFirebaseToken(token, env);
  } catch {
    return { error: json(401, { error: 'Sesión inválida o expirada.' }) };
  }
  const admins = String(env.ADMIN_UID).split(',').map(uid => uid.trim()).filter(Boolean);
  if (!admins.includes(user.uid)) return { error: json(403, { error: 'Esta cuenta no puede gestionar imágenes.' }) };
  const project = encodeURIComponent(env.FIREBASE_PROJECT_ID);
  const account = encodeURIComponent(user.uid);
  const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/admins/${account}`;
  try {
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token }, redirect: 'error', cache: 'no-store'
    });
    const allowed = response.status === 404
      ? user.claims.admin === true
      : response.ok && (await response.json()).fields?.active?.booleanValue === true;
    if (!allowed) return { error: json(403, { error: 'Permiso de imágenes no confirmado.' }) };
  } catch {
    return { error: json(503, { error: 'No se pudo confirmar el permiso.' }) };
  }
  return { user };
}

function checkUidRate(env, uid) {
  const limit = Number(env.SUBIDAS_POR_HORA) > 0 ? Number(env.SUBIDAS_POR_HORA) : DEFAULT_RATE_LIMIT;
  const rate = hit('uid', uid, limit, UID_WINDOW_MS);
  if (rate.allowed) return null;
  return json(429, { error: 'Demasiadas operaciones. Intenta más tarde.' }, { 'Retry-After': String(rate.retryAfter) });
}

function checkIpRate(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'desconocida';
  const rate = hit('ip', ip, IP_LIMIT, IP_WINDOW_MS);
  if (rate.allowed) return null;
  return json(429, { error: 'Demasiadas peticiones. Intenta más tarde.' }, { 'Retry-After': String(rate.retryAfter) });
}

async function readWithLimit(file, maxBytes) {
  const reader = file.stream().getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function handleUpload(request, env) {
  const ipBlock = checkIpRate(request);
  if (ipBlock) return ipBlock;

  const lengthHeader = request.headers.get('Content-Length');
  if (lengthHeader === null) return json(411, { error: 'Falta Content-Length.' });
  const declared = Number(lengthHeader);
  if (!Number.isFinite(declared) || declared < 0) return json(411, { error: 'Content-Length inválido.' });
  if (declared > MAX_BYTES + MULTIPART_MARGIN) return json(413, { error: 'La imagen supera 2 MB.' });

  const auth = await authenticate(request, env);
  if (auth.error) return auth.error;
  const rateBlock = checkUidRate(env, auth.user.uid);
  if (rateBlock) return rateBlock;

  let form;
  try {
    form = await request.formData();
  } catch {
    return json(400, { error: 'Se esperaba un formulario multipart.' });
  }
  const file = form.get('archivo');
  const prefijo = String(form.get('prefijo') || 'products');
  const slug = String(form.get('slug') || '');
  if (!ALLOWED_PREFIXES.has(prefijo)) return json(400, { error: 'Prefijo no permitido.' });
  if (!SLUG.test(slug)) return json(400, { error: 'Slug inválido.' });
  if (!(file instanceof File)) return json(400, { error: 'Falta el archivo.' });
  if (file.size > MAX_BYTES) return json(413, { error: 'La imagen supera 2 MB.' });
  const bytes = await readWithLimit(file, MAX_BYTES);
  if (!bytes) return json(413, { error: 'La imagen supera 2 MB.' });
  if (!isValidWebp(bytes)) {
    return json(415, { error: `Solo se aceptan imágenes WebP de hasta ${MAX_DIMENSION}×${MAX_DIMENSION}.` });
  }

  const key = `${prefijo}/${slug}.webp`;
  try {
    const stored = await env.BUCKET.put(key, bytes, {
      onlyIf: new Headers({ 'If-None-Match': '*' }),
      httpMetadata: {
        contentType: 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable'
      }
    });
    if (!stored) return json(409, { error: 'Ya existe una imagen con ese nombre.' });
  } catch {
    return json(503, { error: 'No se pudo guardar la imagen.' });
  }
  return json(201, { path: key });
}

async function handleDelete(request, env) {
  const ipBlock = checkIpRate(request);
  if (ipBlock) return ipBlock;

  const auth = await authenticate(request, env);
  if (auth.error) return auth.error;
  const rateBlock = checkUidRate(env, auth.user.uid);
  if (rateBlock) return rateBlock;

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Se esperaba JSON con { path }.' });
  }
  const key = typeof body?.path === 'string' ? body.path : '';
  if (!KEY.test(key)) return json(400, { error: 'Clave inválida.' });
  try {
    await env.BUCKET.delete(key);
  } catch {
    return json(503, { error: 'No se pudo borrar la imagen.' });
  }
  return new Response(null, { status: 204, headers: baseHeaders });
}

async function handleGet(rawKey, request, env, origin, allowed) {
  let key;
  try {
    key = decodeURIComponent(rawKey);
  } catch {
    return json(404, { error: 'No encontrado.' });
  }
  if (!KEY.test(key)) return json(404, { error: 'No encontrado.' }, corsHeaders(origin, allowed));
  let object;
  try {
    object = await env.BUCKET.get(key);
  } catch {
    return json(503, { error: 'Imagen temporalmente inaccesible.' }, corsHeaders(origin, allowed));
  }
  if (!object) return json(404, { error: 'No encontrado.' }, corsHeaders(origin, allowed));
  const headers = new Headers({
    ...baseHeaders,
    'Content-Type': 'image/webp',
    'Cache-Control': object.httpMetadata?.cacheControl || 'public, max-age=3600',
    ETag: object.httpEtag,
    ...corsHeaders(origin, allowed)
  });
  if (request.headers.get('If-None-Match') === object.httpEtag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(object.body, { headers });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = getAllowedOrigins(env);
    const url = new URL(request.url);
    const rawKey = url.pathname.replace(/^\/+/, '');

    if (request.method === 'OPTIONS') {
      if (allowed.length === 0) console.error('ALLOWED_ORIGINS está vacío; se rechazan los preflight.');
      if (origin && allowed.includes(origin)) {
        return new Response(null, { status: 204, headers: { ...baseHeaders, ...corsHeaders(origin, allowed) } });
      }
      return json(403, { error: 'Origen no permitido.' });
    }

    if (rawKey === 'health' && request.method === 'GET') {
      return json(200, { ok: true }, { 'Cache-Control': 'no-store', ...corsHeaders(origin, allowed) });
    }

    if (rawKey === 'upload') {
      if (request.method !== 'POST' && request.method !== 'DELETE') {
        return json(405, { error: 'Método no permitido.' }, { Allow: 'POST, DELETE, OPTIONS' });
      }
      if (origin && !allowed.includes(origin)) {
        if (allowed.length === 0) console.error('ALLOWED_ORIGINS está vacío; se rechazan las escrituras con Origin.');
        return json(403, { error: 'Origen no permitido.' });
      }
      const cors = corsHeaders(origin, allowed);
      const response = request.method === 'POST' ? await handleUpload(request, env) : await handleDelete(request, env);
      if (Object.keys(cors).length > 0 && !response.headers.has('Access-Control-Allow-Origin')) {
        const headers = new Headers(response.headers);
        for (const [k, v] of Object.entries(cors)) headers.set(k, v);
        return new Response(response.body, { status: response.status, headers });
      }
      return response;
    }

    if (request.method === 'GET') return handleGet(rawKey, request, env, origin, allowed);
    return json(404, { error: 'Ruta no encontrada.' });
  }
};
