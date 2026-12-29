import { collection, doc, getDocFromServer, getDocsFromServer, type Firestore } from 'firebase/firestore';
import { cmsProductSchema, packageSchema } from '../data/schema.ts';
import type { CmsPackage } from '../types/shop.ts';
import { invalidateCatalog, recordAudit, syncRef, tryPublish } from './publish.ts';
import { transact } from './transaction.ts';

export const MAX_ACTIVE_PACKAGES = 6;

function validateItems(items: CmsPackage['items'], activeProductIds: ReadonlySet<string>) {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.productId)) throw new Error('Producto duplicado en el paquete: ' + item.productId);
    seen.add(item.productId);
    if (!activeProductIds.has(item.productId)) {
      throw new Error('Producto inactivo o inexistente en el paquete: ' + item.productId);
    }
  }
}

export async function writePackage(db: Firestore, uid: string, pkg: CmsPackage, create: boolean) {
  if (pkg.cta === 'contenido' && !pkg.items.length) {
    throw new Error('Agrega al menos un producto al paquete antes de guardar.');
  }
  const id = pkg.id;
  // Las consultas van antes de la transacción; la revisión protege contra cambios concurrentes.
  const revision = (await getDocFromServer(syncRef(db))).data()?.revision ?? 0;
  const [products, stored] = await Promise.all([
    getDocsFromServer(collection(db, 'products')),
    getDocsFromServer(collection(db, 'packages'))
  ]);
  const activeProductIds = new Set(products.docs.flatMap(d => {
    const r = cmsProductSchema.safeParse({ ...d.data(), id: d.id });
    return r.success && r.data.active ? [r.data.id] : [];
  }));

  validateItems(pkg.items, activeProductIds);
  const activeCount = stored.docs.filter(d => d.data().archived !== true && d.data().active !== false).length;
  const wasActive = stored.docs.some(d => d.id === id && d.data().archived !== true && d.data().active !== false);
  const becomesActive = (create && pkg.active) || (!create && pkg.active && !wasActive);
  if (becomesActive && activeCount >= MAX_ACTIVE_PACKAGES) {
    throw new Error('Máximo ' + MAX_ACTIVE_PACKAGES + ' paquetes activos. Archiva o desactiva uno antes de activar otro.');
  }

  await transact(db, async tx => {
    if (((await tx.get(syncRef(db))).data()?.revision ?? 0) !== revision) {
      throw new Error('El catálogo cambió. Recarga los datos.');
    }
    const ref = doc(db, 'packages', id);
    const current = await tx.get(ref);
    if (create) {
      if (current.exists()) {
        throw new Error('Ya existe un paquete con el ID "' + id + '".');
      }
    } else if (!current.exists() || current.data().archived === true ||
        (current.data().updatedAt ?? 0) !== pkg.updatedAt) {
      throw new Error('El paquete cambió. Recarga los datos.');
    }
    const next = packageSchema.parse({
      ...pkg,
      id,
      archived: false,
      updatedAt: Math.max(Date.now(), pkg.updatedAt + 1)
    });
    tx.set(ref, next);
    recordAudit(db, tx, uid, 'save', 'packages', id);
    invalidateCatalog(db, tx);
  });
  return tryPublish(db, uid);
}

export async function archivePackage(db: Firestore, uid: string, id: string) {
  const revision = (await getDocFromServer(syncRef(db))).data()?.revision ?? 0;
  await transact(db, async tx => {
    if (((await tx.get(syncRef(db))).data()?.revision ?? 0) !== revision) {
      throw new Error('El catálogo cambió. Recarga los datos.');
    }
    const ref = doc(db, 'packages', id);
    const current = await tx.get(ref);
    if (!current.exists() || current.data().archived === true) {
      throw new Error('El paquete no existe o ya está archivado.');
    }
    // Se conserva el documento para no reutilizar IDs ni romper pedidos históricos.
    tx.update(ref, {
      archived: true,
      active: false,
      updatedAt: Math.max(Date.now(), Number(current.data().updatedAt ?? 0) + 1)
    });
    recordAudit(db, tx, uid, 'archive', 'packages', id);
    invalidateCatalog(db, tx);
  });
  return tryPublish(db, uid);
}
