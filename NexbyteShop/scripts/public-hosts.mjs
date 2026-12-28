/**
 * Orígenes públicos (no secretos) que entran en la CSP de Hosting.
 * Solo se usa esta lista explícita y `NEXBYTE_WORKER_ORIGIN` (si se define en el entorno);
 * el escaneo de `dist/` únicamente sirve para advertir de hosts externos no listados.
 */
export { R2_PUBLIC_ORIGIN as R2_PUBLIC_BASE } from '../src/data/schema.ts';

/** Orígenes del Worker (p. ej. "https://nexbyteshop-r2-upload.<subdominio>.workers.dev"). */
export const WORKER_ORIGINS = [
  'https://nexbyteshop-r2-upload.fernandomartinezg1d.workers.dev'
];
