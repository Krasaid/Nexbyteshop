import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';
import { validateBuildEnv } from './build-env.mjs';
import { imageOrigin } from '../src/data/schema.ts';
import { R2_PUBLIC_BASE } from './public-hosts.mjs';
import { resolveWorkerOrigins } from './build-firebase-config.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
// Solo en Node. Las variables privadas no se incorporan a la aplicación ni a Hosting.
export function loadPreflightEnv(root = process.cwd()) {
  return loadEnv('production', root, ['PUBLIC_', 'NEXBYTE_ALLOW_R2_DEV', 'NEXBYTE_WORKER_ORIGIN', 'ADMIN_UID', 'ALLOWED_ORIGINS']);
}

export function problems(env, rc, worker, template, warn = console.warn) {
  const errors = [];
  const project = 'nexbyteshop-5e1a1';
  const site = 'nexbyteshop';
  if (rc.projects?.default !== project || JSON.stringify(rc.targets?.[project]?.hosting?.tienda) !== JSON.stringify([site])
    || template.hosting?.target !== 'tienda' || template.hosting.public !== 'dist' || template.firestore?.rules !== 'firestore.rules') {
    errors.push('Destino Firebase o reglas inesperados.');
  }
  try { validateBuildEnv(env); } catch (error) { errors.push(error.message); }
  if (env.NEXBYTE_LOCAL_TEST || env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) errors.push('Modo de ensayo activo.');
  if (worker.vars?.FIREBASE_PROJECT_ID !== project || worker.r2_buckets?.length !== 1
    || worker.r2_buckets[0].binding !== 'BUCKET' || worker.r2_buckets[0].bucket_name !== site) {
    errors.push('Proyecto o binding de R2 incorrecto.');
  }
  if (!worker.compatibility_flags?.includes('fetch_redirect_error')) errors.push('Falta fetch_redirect_error en el Worker.');
  const origins = resolveWorkerOrigins(env);
  const isR2Dev = origin => /(^|\.)r2\.dev$/i.test(new URL(origin).hostname.replace(/\.$/, ''));
  if (origins.some(isR2Dev)) errors.push('No añadas r2.dev a los orígenes del Worker.');
  for (const key of ['PUBLIC_R2_UPLOAD_URL', 'PUBLIC_R2_BASE']) {
    if (key === 'PUBLIC_R2_BASE' && !env[key]) continue;
    const origin = imageOrigin(env[key]);
    if (key === 'PUBLIC_R2_BASE' && env[key] === R2_PUBLIC_BASE && env.NEXBYTE_ALLOW_R2_DEV === '1') {
      warn('ADVERTENCIA: excepción temporal r2.dev para imágenes públicas. Los límites de solicitudes pueden interrumpir la carga.');
      continue;
    }
    if (!origin || !origins.includes(origin) || isR2Dev(origin) || /\.test$|\.invalid$|localhost$/.test(origin)) {
      errors.push(key + ' requiere un origen HTTPS de imágenes aprobado para la CSP.');
    }
  }
  if ((env.NEXBYTE_WORKER_ORIGIN || '').split(',').some(o => o.trim() && !imageOrigin(o))) errors.push('Origen CSP inválido.');
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map(v => v.trim());
  if (!allowed.includes('https://nexbyteshop.web.app') || !allowed.every(o => o && imageOrigin(o) === o)) {
    errors.push('ALLOWED_ORIGINS debe incluir la tienda y solo orígenes HTTPS exactos.');
  }
  if (!env.ADMIN_UID || !env.ADMIN_UID.split(',').every(id => /^[\w-]{1,128}$/.test(id.trim()))) {
    errors.push('Falta la lista ADMIN_UID del Worker o su formato es inválido.');
  }
  if (Object.keys(env).some(key => /^PUBLIC_.*(?:SECRET|PRIVATE|ACCESS_KEY|TOKEN|PASSWORD|ADMIN_UID)/i.test(key))) {
    errors.push('Se detectó una variable sensible con prefijo público.');
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = { ...loadPreflightEnv(), ...process.env };
  const errors = problems(env, json('.firebaserc'), json('workers/r2-upload/wrangler.jsonc'), json('firebase.template.json'));
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major !== 24 || minor < 12) errors.push('Se requiere Node 24.12 o posterior de la rama 24.');
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    for (const args of [
      ['audit', '--audit-level=moderate'],
      ['--prefix', 'workers/r2-upload', 'audit', '--audit-level=moderate'],
      ['run', 'validate:release']
    ]) {
      const result = spawnSync('npm', args, { stdio: 'inherit' });
      if (result.status !== 0) process.exit(result.status ?? 1);
    }
    console.log('Verificación local completada. No se ha desplegado ni validado el acceso remoto.');
  }
}
