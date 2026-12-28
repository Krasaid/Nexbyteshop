import { collection, doc, getDocFromServer, getDocsFromServer, query, where, type Firestore } from 'firebase/firestore';
import { cmsCategorySchema } from '../data/schema.ts';
import type { CmsCategory } from '../types/shop.ts';
import { invalidateCatalog, recordAudit, syncRef, tryPublish } from './publish.ts';
import { transact } from './transaction.ts';

export async function writeCategory(db: Firestore, uid: string, category: CmsCategory, create: boolean) {
  await transact(db, async tx => {
    let id = category.id;
    let ref = doc(db, 'categories', String(id));
    let current = await tx.get(ref);
    // Los documentos archivados también reservan su ID.
    if (create) {
      while (current.exists()) {
        if (!Number.isSafeInteger(++id)) throw new Error('ID de categoría fuera de rango.');
        ref = doc(db, 'categories', String(id));
        current = await tx.get(ref);
      }
    } else if (!current.exists() || current.data().archived || (current.data().updatedAt ?? 0) !== category.updatedAt) {
      throw new Error('La categoría cambió. Recarga los datos.');
    }
    const next = cmsCategorySchema.parse({ ...category, id, updatedAt: Math.max(Date.now(), category.updatedAt + 1) });
    tx.set(ref, next);
    recordAudit(db, tx, uid, 'save', 'categories', ref.id);
    invalidateCatalog(db, tx);
  });
  return tryPublish(db, uid);
}

export async function archiveCategory(db: Firestore, uid: string, id: number) {
  // Las consultas del SDK web quedan fuera de la transacción. Toda asignación
  // incrementa la revisión, que protege el resultado incluso ante altas nuevas.
  const sync = syncRef(db);
  const revision = (await getDocFromServer(sync)).data()?.revision ?? 0;
  const assigned = await getDocsFromServer(query(collection(db, 'products'), where('category', '==', id)));
  if (!assigned.empty) throw new Error('Reasigna primero estos productos: ' + assigned.docs.map(d => d.id).join(', '));
  await transact(db, async tx => {
    const ref = doc(db, 'categories', String(id));
    const current = await tx.get(ref);
    if (!current.exists() || current.data().archived || ((await tx.get(sync)).data()?.revision ?? 0) !== revision) {
      throw new Error('El catálogo cambió. Revisa la categoría.');
    }
    tx.update(ref, { archived: true });
    recordAudit(db, tx, uid, 'archive', 'categories', ref.id);
    invalidateCatalog(db, tx);
  });
  return tryPublish(db, uid);
}
