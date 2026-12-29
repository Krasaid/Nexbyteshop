import { transact } from './transaction.ts';
import {
  collection, doc, getDocFromServer, getDocsFromServer, increment,
  serverTimestamp, type Firestore, type Transaction, type DocumentSnapshot
} from 'firebase/firestore';
import { cmsCategorySchema, cmsProductSchema, packageSchema, slideSchema } from '../data/schema.ts';
import type { CatalogData, Featured } from '../types/shop.ts';
import { buildStorefrontCatalog } from './cms-logic.ts';

export const syncRef = (db: Firestore) => doc(db, 'sync/catalog');

export function recordAudit(db: Firestore, tx: Transaction, actorUid: string, action: string,
  entity: 'categories' | 'catalogs' | 'packages', entityId: string) {
  tx.set(doc(collection(db, 'audit')), { actorUid, action, entity, entityId, createdAt: serverTimestamp() });
}

export function invalidateCatalog(db: Firestore, tx: Transaction, featured?: Featured[]) {
  tx.set(syncRef(db), { revision: increment(1), ...(featured && { featured }) }, { merge: true });
}

// La revisión debe leerse antes de iniciar todas las consultas al servidor.
export async function readCatalogSource(db: Firestore, snapshot?: DocumentSnapshot) {
  const meta = (snapshot ?? await getDocFromServer(syncRef(db))).data();
  const [categories, products, packages] = await Promise.all([
    getDocsFromServer(collection(db, 'categories')),
    getDocsFromServer(collection(db, 'products')),
    getDocsFromServer(collection(db, 'packages'))
  ]);
  const slides = meta?.featured ?? (await getDocFromServer(doc(db, 'catalogs/storefront'))).data()?.featured ?? [];
  const catalog = buildStorefrontCatalog(
    categories.docs.filter(d => d.data().archived !== true).map(d => cmsCategorySchema.parse({ ...d.data(), id: Number(d.id) })),
    products.docs.map(d => cmsProductSchema.parse({ ...d.data(), id: d.id }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    slideSchema.array().parse(slides),
    packages.docs.map(d => packageSchema.parse({ ...d.data(), id: d.id }))
  );
  return { revision: Number(meta?.revision ?? 0), catalog };
}

export async function commitCatalog(db: Firestore, source: { revision: number; catalog: CatalogData }, actorUid: string) {
  return transact(db, async tx => {
    const ref = syncRef(db);
    const state = (await tx.get(ref)).data();
    if ((state?.revision ?? 0) !== source.revision) throw new Error('El catálogo cambió. Vuelve a sincronizar.');
    if (state?.published === source.revision) return;
    tx.set(doc(db, 'catalogs/storefront'), {
      ...source.catalog, revision: source.revision, updatedAt: serverTimestamp()
    });
    tx.set(doc(db, 'quotes/current'), { revision: source.revision });
    recordAudit(db, tx, actorUid, 'publish', 'catalogs', 'storefront-' + source.revision);
    tx.set(ref, { revision: source.revision, published: source.revision }, { merge: true });
  });
}

export async function publishCatalog(db: Firestore, actorUid: string) {
  await commitCatalog(db, await readCatalogSource(db), actorUid);
}

export async function tryPublish(db: Firestore, actorUid: string) {
  try {
    const snapshot = await getDocFromServer(syncRef(db));
    const meta = snapshot.data();
    if (meta && meta.published !== meta.revision) {
      await commitCatalog(db, await readCatalogSource(db, snapshot), actorUid);
    }
    return 'published' as const;
  } catch {
    return 'pending' as const;
  }
}
