import { collection, doc, onSnapshot } from 'firebase/firestore';
import { cmsCategorySchema, cmsProductSchema, orderSchema, slideSchema, packageSchema } from '../data/schema';
import type { CmsCategory, CmsPackage, CmsProduct, Featured, Order, OrderStatus } from '../types/shop';
import { archiveCategory, writeCategory } from './categories';
import { archivePackage, writePackage } from './cms-packages';
import { publishCatalog, syncRef, tryPublish } from './publish';
import { saveInventory, saveOrder, type CreateOrderInput, type InventoryReason } from './inventory';
import { getDb, getFirebaseAuth } from './adminFirebase';

export type { CreateOrderInput };

function actor() {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) throw new Error('Sesión de administración requerida.');
  return uid;
}

export function watchPending(onData: (pending: number | null) => void, onError: (error: Error) => void) {
  return onSnapshot(syncRef(getDb()), snapshot => {
    const data = snapshot.data();
    onData(data && data.revision !== data.published ? data.revision : null);
  }, onError);
}

export function watchCategories(
  onData: (categories: CmsCategory[]) => void,
  onError: (error: Error) => void
) {
  const q = collection(getDb(), 'categories');
  return onSnapshot(q, snapshot => {
    const items: CmsCategory[] = [];
    const invalid: string[] = [];
    for (const entry of snapshot.docs) {
      if (entry.data().archived === true) continue;
      const parsed = cmsCategorySchema.safeParse({ ...entry.data(), id: Number(entry.id) });
      if (parsed.success) items.push(parsed.data);
      else invalid.push(entry.ref.path + ' (' + parsed.error.issues.map(i => i.path.join('.')).join(', ') + ')');
    }
    if (invalid.length) onError(new Error('Documentos inválidos (' + invalid.length + '): ' + invalid.join(', ')));
    items.sort((a, b) => a.order - b.order || a.id - b.id);
    onData(items);
  }, onError);
}

export function watchProducts(
  onData: (products: CmsProduct[]) => void,
  onError: (error: Error) => void
) {
  return onSnapshot(collection(getDb(), 'products'), snapshot => {
    const items: CmsProduct[] = [];
    const invalid: string[] = [];
    for (const entry of snapshot.docs) {
      const parsed = cmsProductSchema.safeParse({ ...entry.data(), id: entry.id });
      if (parsed.success) items.push(parsed.data);
      else invalid.push(entry.ref.path + ' (' + parsed.error.issues.map(i => i.path.join('.')).join(', ') + ')');
    }
    if (invalid.length) onError(new Error('Documentos inválidos (' + invalid.length + '): ' + invalid.join(', ')));
    items.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    onData(items);
  }, onError);
}

export function watchOrders(
  onData: (orders: Order[]) => void,
  onError: (error: Error) => void
) {
  const q = collection(getDb(), 'orders');
  return onSnapshot(q, snapshot => {
    const items: Order[] = [];
    const invalid: string[] = [];
    for (const entry of snapshot.docs) {
      const parsed = orderSchema.safeParse({ ...entry.data(), id: entry.id });
      if (parsed.success) items.push(parsed.data);
      else invalid.push(entry.ref.path + ' (' + parsed.error.issues.map(i => i.path.join('.')).join(', ') + ')');
    }
    if (invalid.length) onError(new Error('Documentos inválidos (' + invalid.length + '): ' + invalid.join(', ')));
    onData(items.sort((a, b) => b.createdAt - a.createdAt));
  }, onError);
}

export function watchFeaturedSlides(
  onData: (featured: Featured[]) => void,
  onError: (error: Error) => void
) {
  return onSnapshot(doc(getDb(), 'catalogs/storefront'), snapshot => {
    if (!snapshot.exists()) {
      onData([]);
      return;
    }
    const raw = snapshot.data()?.featured;
    if (!Array.isArray(raw)) {
      onData([]);
      return;
    }
    const slides = raw
      .map(item => slideSchema.safeParse(item))
      .filter((r): r is { success: true; data: Featured } => r.success)
      .map(r => r.data);
    onData(slides);
  }, onError);
}

export function watchPackages(
  onData: (packages: CmsPackage[]) => void,
  onError: (error: Error) => void
) {
  return onSnapshot(collection(getDb(), 'packages'), snapshot => {
    const items: CmsPackage[] = [];
    const invalid: string[] = [];
    for (const entry of snapshot.docs) {
      const parsed = packageSchema.safeParse({ ...entry.data(), id: entry.id });
      if (parsed.success) items.push(parsed.data);
      else invalid.push(entry.ref.path + ' (' + parsed.error.issues.map(i => i.path.join('.')).join(', ') + ')');
    }
    if (invalid.length) onError(new Error('Documentos inválidos (' + invalid.length + '): ' + invalid.join(', ')));
    items.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    onData(items);
  }, onError);
}

export async function publishStorefrontCatalog() {
  await publishCatalog(getDb(), actor());
}

export function saveCategory(category: CmsCategory, create: boolean) {
  return writeCategory(getDb(), actor(), category, create);
}

export function deleteCategory(id: number) {
  return archiveCategory(getDb(), actor(), id);
}

export function savePackage(pkg: CmsPackage, create: boolean) {
  return writePackage(getDb(), actor(), pkg, create);
}

export function archivePackageById(id: string) {
  return archivePackage(getDb(), actor(), id);
}

async function writeProduct(product: CmsProduct, reason: InventoryReason, slide?: Featured | null) {
  const db = getDb();
  const uid = actor();
  await saveInventory(db, uid, product, reason, slide);
  return tryPublish(db, uid);
}

export function saveProduct(product: CmsProduct, slide?: Featured | null) {
  return writeProduct(product, 'edición', slide);
}

export function deactivateProduct(product: CmsProduct) {
  return writeProduct({ ...product, active: false }, 'desactivar', null);
}

export function updateProductStock(product: CmsProduct, stock: number, minStock: number) {
  return writeProduct({ ...product, stock, minStock }, 'ajuste');
}

export function createOrder(input: CreateOrderInput) {
  return saveOrder(getDb(), actor(), { create: input });
}

export function updateOrderStatus(order: Order, status: OrderStatus, received: boolean) {
  return saveOrder(getDb(), actor(), { orderId: order.id, status, received });
}
