#!/usr/bin/env node
/**
 * Subida de imágenes de productos a Cloudflare R2 (fase 5).
 *
 *   node scripts/r2.mjs sync                     sube todo public/img a R2
 *   node scripts/r2.mjs upload <archivo> [slug]  sube una imagen y muestra su URL
 *   node scripts/r2.mjs url <slug>               imprime la URL pública
 *   node scripts/r2.mjs sign <slug> [segundos]   imprime una URL firmada (por defecto 1 hora)
 *   node scripts/r2.mjs list                     lista las imágenes del bucket
 *   node scripts/r2.mjs check                    verifica la conexión y el modo configurado
 *
 * Lee las variables de .env (o del entorno): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
 * R2_SECRET_ACCESS_KEY, R2_BUCKET, PUBLIC_R2_BASE y R2_URL_MODE. Las claves de
 * acceso se guardan en Vault o en .env; este script nunca las imprime.
 */
import { S3Client, PutObjectCommand, ListObjectsV2Command, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const MAX_BYTES = 2 * 1024 * 1024;

/** Carga .env si existe (Node 20+); si no, usa las variables del entorno. */
function loadEnv() {
  try { process.loadEnvFile(join(root, '.env')); } catch { /* solo variables del entorno */ }
}

/** Configuración R2 desde el entorno. Falla temprano y sin revelar secretos. */
function config() {
  loadEnv();
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
    throw new Error('Falta la configuración de R2. Define R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_BUCKET en .env (o en Vault).');
  }
  return {
    accountId: R2_ACCOUNT_ID,
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    bucket: R2_BUCKET
  };
}

function client(cfg) {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey }
  });
}

/** La clave en R2 siempre es img/<slug>.webp, igual que public/img local. */
export function keyOf(slug) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(slug)) throw new Error('Slug inválido: ' + slug);
  return `img/${slug}.webp`;
}

/** URL pública del bucket (PUBLIC_R2_BASE). Es la misma que usa la tienda. */
function publicUrl(key) {
  const base = (process.env.PUBLIC_R2_BASE ?? '').replace(/\/+$/, '');
  if (!base) throw new Error('Falta PUBLIC_R2_BASE en .env para imprimir la URL pública.');
  return `${base}/${key}`;
}

/** Confirma por los primeros bytes que el archivo es WebP de verdad. */
function assertWebp(bytes, label) {
  const riff = String.fromCharCode(...bytes.subarray(0, 4));
  const webp = String.fromCharCode(...bytes.subarray(8, 12));
  if (bytes.length < 12 || riff !== 'RIFF' || webp !== 'WEBP') {
    throw new Error('No es una imagen WebP válida: ' + label);
  }
}

async function putObject(s3, bucket, key, file) {
  const bytes = readFileSync(file);
  if (bytes.length > MAX_BYTES) throw new Error('La imagen pesa más de 2 MB: ' + file);
  assertWebp(bytes, file);
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: bytes,
    ContentType: 'image/webp',
    CacheControl: 'public, max-age=31536000, immutable',
    Metadata: { sha256: createHash('sha256').update(bytes).digest('hex').slice(0, 16) }
  }));
}

async function main() {
  loadEnv();
  const [action, ...args] = process.argv.slice(2);
  if (!action) {
    console.log('Uso: node scripts/r2.mjs <sync|upload|url|sign|list|check> [argumentos]');
    process.exitCode = 1;
    return;
  }

  if (action === 'url') {
    if (!args[0]) throw new Error('Falta el slug. Uso: node scripts/r2.mjs url <slug>');
    console.log(publicUrl(keyOf(args[0])));
    return;
  }

  const cfg = config();

  if (action === 'check') {
    const s3 = client(cfg);
    const key = keyOf('pulse');
    const head = await s3.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key })).catch(() => null);
    const mode = process.env.R2_URL_MODE ?? 'public';
    console.log(`Conexión correcta con el bucket ${cfg.bucket}. Modo de URLs: ${mode}.`);
    console.log(head ? `img/pulse.webp ya existe (${head.ContentLength} bytes).` : 'img/pulse.webp no está en el bucket todavía; ejecuta sync para subir las imágenes.');
    return;
  }

  if (action === 'list') {
    const s3 = client(cfg);
    let token;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: cfg.bucket, Prefix: 'img/', ContinuationToken: token }));
      for (const { Key, Size } of page.Contents ?? []) console.log(`${Key}  ${Size} bytes`);
      token = page.NextContinuationToken;
    } while (token);
    return;
  }

  if (action === 'sign') {
    if (!args[0]) throw new Error('Falta el slug. Uso: node scripts/r2.mjs sign <slug> [segundos]');
    const seconds = Number(args[1] ?? 3600);
    if (!Number.isInteger(seconds) || seconds < 60 || seconds > 604800) {
      throw new Error('La vigencia debe estar entre 60 y 604800 segundos.');
    }
    const s3 = client(cfg);
    const key = keyOf(args[0]);
    const url = await getSignedUrl(s3, new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }), { expiresIn: seconds });
    console.log(url);
    return;
  }

  if (action === 'upload') {
    const file = args[0];
    if (!file || !existsSync(file)) throw new Error('Falta el archivo. Uso: node scripts/r2.mjs upload <archivo> [slug]');
    const slug = args[1] ?? file.slice(0, -extname(file).length).split('/').pop();
    const key = keyOf(slug);
    const s3 = client(cfg);
    await putObject(s3, cfg.bucket, key, file);
    console.log(`Subida ${key} (${statSync(file).size} bytes).`);
    const mode = process.env.R2_URL_MODE ?? 'public';
    if (mode === 'signed') {
      const url = await getSignedUrl(s3, new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }), { expiresIn: 3600 });
      console.log('URL firmada (1 hora): ' + url);
    } else {
      console.log('URL pública: ' + publicUrl(key));
    }
    return;
  }

  if (action === 'sync') {
    const dir = join(root, 'public/img');
    const files = readdirSync(dir).filter(f => f.endsWith('.webp')).sort();
    if (!files.length) throw new Error('No hay imágenes WebP en public/img.');
    const s3 = client(cfg);
    for (const file of files) {
      const slug = file.slice(0, -5);
      const key = keyOf(slug);
      await putObject(s3, cfg.bucket, key, join(dir, file));
      console.log(`Subida ${key} (${statSync(join(dir, file)).size} bytes).`);
    }
    const base = (process.env.PUBLIC_R2_BASE ?? '').replace(/\/+$/, '');
    console.log(`${files.length} imágenes en R2. ${base ? 'La tienda usará ' + base + '/img/<slug>.webp.' : 'Falta PUBLIC_R2_BASE para que la tienda use las URLs remotas.'}`);
    return;
  }

  throw new Error('Acción desconocida: ' + action);
}

main().catch(error => {
  console.error(String(error instanceof Error ? error.message : error));
  process.exitCode = 1;
});
