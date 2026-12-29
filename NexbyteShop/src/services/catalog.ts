import { connectFirestoreEmulator, doc, getDoc, getFirestore } from 'firebase/firestore/lite';
import { parseCatalog } from '../data/schema';
import { packages as illustrativePackages } from '../data/paquetes';
import { getFirebaseApp, isEmulatorMode } from './firebase';

const CATALOG_TIMEOUT_MS = 10_000;

function publicDatabase() {
  const db = getFirestore(getFirebaseApp());
  if (isEmulatorMode()) connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return db;
}

let database: ReturnType<typeof publicDatabase> | undefined;

// Firestore Lite consulta el servidor en cada lectura, sin caché de documentos.
export class QuotePaused extends Error {}

export async function readCatalog(forQuote = false) {
  database ??= publicDatabase();
  const reference = doc(database, 'catalogs/storefront');
  let timer: number | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('Tiempo de espera agotado')), CATALOG_TIMEOUT_MS);
    });
    const snapshot = await Promise.race([getDoc(reference), timeout]);
    if (!snapshot.exists()) throw new Error('Catálogo sin publicar');
    const { updatedAt: _updatedAt, revision: _revision, ...catalog } = snapshot.data();
    const result = parseCatalog(catalog);
    if (forQuote) {
      if (!Number.isSafeInteger(_revision) || _revision < 0) throw new QuotePaused();
      try {
        const gate = await Promise.race([getDoc(doc(database, 'quotes/current')), timeout]);
        if (gate.data()?.revision !== _revision) throw new QuotePaused();
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'permission-denied') throw new QuotePaused();
        throw error;
      }
    }
    // Hasta que el CMS publique paquetes, la sección de emprendedores usa los
    // paquetes ilustrativos locales con su precio comercial y componentes.
    return { ...result, packages: result.packages.length ? result.packages : illustrativePackages };
  } finally {
    window.clearTimeout(timer);
  }
}
