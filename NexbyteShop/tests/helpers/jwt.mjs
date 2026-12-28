import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';

export const PROJECT_ID = 'nexbyteshop-5e1a1';

export function createSigner(kid = 'clave-prueba') {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  function sign(claims, header = {}) {
    const encodedHeader = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT', ...header })).toString('base64url');
    const encodedPayload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signature = cryptoSign('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`), privateKey)
      .toString('base64url');
    return `${encodedHeader}.${encodedPayload}.${signature}`;
  }
  return { jwks: { keys: [jwk] }, sign };
}

export function baseClaims(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    sub: 'uid-admin',
    iat: now,
    auth_time: now,
    exp: now + 3600,
    ...overrides
  };
}
