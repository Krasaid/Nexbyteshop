const DEFAULT_KEYS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const KEYS_TTL_MS = 5 * 60 * 1000;
const JWKS_TIMEOUT_MS = 5000;

export const CLOCK_SKEW_S = 60;
// Los ID tokens de Firebase duran 1 h y el SDK solo los renueva al expirar.
export const TOKEN_MAX_AGE_S = 3600;
// `auth_time` solo cambia al volver a iniciar sesión.
export const SESSION_MAX_AGE_S = 24 * 60 * 60;

let cachedKeys = { body: null, fetchedAt: 0 };

export function resetKeyCache() {
  cachedKeys = { body: null, fetchedAt: 0 };
}

function base64UrlBytes(text) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function loadKeys(env, force = false) {
  const now = Date.now();
  if (!force && cachedKeys.body && now - cachedKeys.fetchedAt < KEYS_TTL_MS) return cachedKeys.body;
  const response = await fetch(env.JWKS_URL || DEFAULT_KEYS_URL, {
    signal: AbortSignal.timeout(JWKS_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error('Claves públicas no disponibles');
  cachedKeys = { body: await response.json(), fetchedAt: now };
  return cachedKeys.body;
}

function decodeSegment(part) {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlBytes(part)));
  } catch {
    throw new Error('Token inválido');
  }
}

/** Verifica el ID token de Firebase (RS256 contra las claves públicas de Google). */
export async function verifyFirebaseToken(token, env, options = {}) {
  if (typeof token !== 'string') throw new Error('Token inválido');
  const jwtShape = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
  if (!jwtShape.test(token)) throw new Error('Token inválido');
  const [headerPart, payloadPart, signaturePart] = token.split('.');
  const header = decodeSegment(headerPart);
  const claims = decodeSegment(payloadPart);
  if (!header || header.alg !== 'RS256' || !header.kid) throw new Error('Token inválido');
  if (!claims || typeof claims !== 'object') throw new Error('Token inválido');

  const projectId = env.FIREBASE_PROJECT_ID || 'nexbyteshop-5e1a1';
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) throw new Error('Audiencia inválida');
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Emisor inválido');
  if (!claims.sub || typeof claims.sub !== 'string') throw new Error('Token sin sujeto');
  if (typeof claims.exp !== 'number' || claims.exp <= now) throw new Error('Token expirado');
  if (typeof claims.iat !== 'number') throw new Error('Token sin iat');
  if (claims.iat > now + CLOCK_SKEW_S) throw new Error('Token emitido en el futuro');
  if (now - claims.iat > TOKEN_MAX_AGE_S + CLOCK_SKEW_S) throw new Error('Token demasiado antiguo');
  if (typeof claims.auth_time !== 'number') throw new Error('Token sin auth_time');
  if (claims.auth_time > now + CLOCK_SKEW_S) throw new Error('auth_time en el futuro');
  if (now - claims.auth_time > SESSION_MAX_AGE_S) throw new Error('Sesión caducada; vuelve a iniciar sesión');

  let keys = options.jwks ?? (await loadKeys(env));
  let key = keys?.keys?.find(item => item.kid === header.kid);
  if (!key && !options.jwks) {
    keys = await loadKeys(env, true);
    key = keys?.keys?.find(item => item.kid === header.kid);
  }
  if (!key) throw new Error('Clave de firma desconocida');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    key,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlBytes(signaturePart),
    signed
  );
  if (!valid) throw new Error('Firma inválida');
  return { uid: claims.sub, claims };
}
