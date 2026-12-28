import { loadEnv } from 'vite';

export function validateBuildEnv(env, local = false) {
  const key = env.PUBLIC_FIREBASE_API_KEY;
  if (local && env.PUBLIC_CATALOG_SOURCE === 'emulator' && key === 'demo-key') return;
  if (!/^AIza[\w-]{35}$/.test(key ?? '') || /demo|placeholder|example/i.test(key)) {
    throw new Error('PUBLIC_FIREBASE_API_KEY ausente o inválida para producción.');
  }
  if (env.PUBLIC_CATALOG_SOURCE && env.PUBLIC_CATALOG_SOURCE !== 'firestore') {
    throw new Error('La entrega comercial requiere el catálogo de Firestore.');
  }
}

export function checkBuildEnv(root, local = false) {
  const env = loadEnv('production', root, 'PUBLIC_');
  validateBuildEnv(env, local);
  return env.PUBLIC_FIREBASE_API_KEY;
}
