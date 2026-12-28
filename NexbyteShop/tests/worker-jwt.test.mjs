import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyFirebaseToken, TOKEN_MAX_AGE_S, SESSION_MAX_AGE_S } from '../workers/r2-upload/src/auth.js';
import { createSigner, baseClaims, PROJECT_ID } from './helpers/jwt.mjs';

const env = { FIREBASE_PROJECT_ID: PROJECT_ID };
const signer = createSigner();
const now = () => Math.floor(Date.now() / 1000);

const verify = (token, jwks = signer.jwks) => verifyFirebaseToken(token, env, { jwks });

test('acepta un token vigente y devuelve su uid', async () => {
  const result = await verify(signer.sign(baseClaims()));
  assert.equal(result.uid, 'uid-admin');
});

test('acepta un token emitido hace 11 minutos (escenario /admin abierto)', async () => {
  const t = now();
  const result = await verify(signer.sign(baseClaims({ iat: t - 660, exp: t + 3600 - 660 })));
  assert.equal(result.uid, 'uid-admin');
});

test('rechaza iat en el futuro más allá del margen de 60 s', async () => {
  const t = now();
  await assert.rejects(verify(signer.sign(baseClaims({ iat: t + 120, exp: t + 7200 }))), /futuro/);
  await assert.rejects(verify(signer.sign(baseClaims({ iat: t + 61, exp: t + 7200 }))), /futuro/);
  await assert.doesNotReject(verify(signer.sign(baseClaims({ iat: t + 30, exp: t + 7200 }))));
});

test('rechaza iat más antiguo que 3600 s + 60 s de margen', async () => {
  const t = now();
  await assert.rejects(
    verify(signer.sign(baseClaims({ iat: t - TOKEN_MAX_AGE_S - 61, exp: t + 60 }))),
    /demasiado antiguo/
  );
  await assert.doesNotReject(
    verify(signer.sign(baseClaims({ iat: t - TOKEN_MAX_AGE_S - 30, exp: t + 60 })))
  );
});

test('rechaza auth_time mayor de 24 h y lo acepta dentro del tope', async () => {
  const t = now();
  await assert.rejects(
    verify(signer.sign(baseClaims({ auth_time: t - SESSION_MAX_AGE_S - 1 }))),
    /Sesión caducada/
  );
  await assert.doesNotReject(verify(signer.sign(baseClaims({ auth_time: t - SESSION_MAX_AGE_S + 60 }))));
});

test('rechaza exp vencido, aud/iss incorrectos y falta de auth_time', async () => {
  const t = now();
  await assert.rejects(verify(signer.sign(baseClaims({ exp: t - 1 }))), /expirado/);
  await assert.rejects(verify(signer.sign(baseClaims({ aud: 'otro-proyecto' }))), /Audiencia/);
  await assert.rejects(verify(signer.sign(baseClaims({ iss: 'https://evil.example' }))), /Emisor/);
  const sinAuthTime = baseClaims();
  delete sinAuthTime.auth_time;
  await assert.rejects(verify(signer.sign(sinAuthTime)), /auth_time/);
});

test('rechaza algoritmo, kid desconocido, firma alterada y formato inválido', async () => {
  await assert.rejects(verify(signer.sign(baseClaims(), { alg: 'HS256' })), /Token inválido/);
  await assert.rejects(verify(signer.sign(baseClaims(), { kid: 'otro' })), /Clave de firma desconocida/);
  const valid = signer.sign(baseClaims());
  const tampered = valid.slice(0, -4) + (valid.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  await assert.rejects(verify(tampered), /Firma inválida/);
  await assert.rejects(verify('no-es-un-jwt'), /Token inválido/);
});
