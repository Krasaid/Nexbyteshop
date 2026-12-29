import { transact } from './transaction.ts';
import { collection, getDocFromServer, getDocsFromServer, doc, serverTimestamp, type Firestore, type Transaction } from 'firebase/firestore';
import { cmsCategorySchema, cmsProductSchema, orderSchema, packageSchema, slideSchema } from '../data/schema.ts';
import type { CmsPackage, CmsProduct, Featured, Order, OrderStatus } from '../types/shop.ts';
import {
  checkDeactivation,
  computeOrderTotal,
  computeStockAdjustments,
  generateOrderCode,
  packageLineName
} from './cms-logic.ts';
import { invalidateCatalog, syncRef, tryPublish } from './publish.ts';

export const transitions: Record<OrderStatus, OrderStatus[]> = {
  pendiente: ['confirmado', 'cancelado'],
  confirmado: ['entregado', 'cancelado'],
  enviado: ['entregado'], // Compatibilidad con pedidos antiguos en tránsito.
  entregado: ['devuelto'],
  cancelado: [],
  devuelto: []
};

export type CreateOrderInput = Pick<Order, 'customerName' | 'customerPhone' | 'channel' | 'status' | 'items' | 'notes'> & {
  operationId: string;
};
type Command = { create: CreateOrderInput } | {
  orderId: string;
  status: OrderStatus;
  received?: boolean;
};
type Changes = Record<string, { before: number; after: number }>;

const componentsKey = (items: ReadonlyArray<{ productId: string; quantity: number }>) =>
  items.map(item => item.productId + ':' + item.quantity).sort().join(',');

function record(db: Firestore, tx: Transaction, actorUid: string, operation: string, reason: string,
  changes: Changes, orderId: string | null, from: OrderStatus | null, to: OrderStatus | null) {
  tx.set(doc(db, 'movements', operation), {
    actorUid, createdAt: serverTimestamp(), reason, changes, orderId, from, to,
    physicallyReceived: to === 'devuelto'
  });
}

export async function applyOrder(db: Firestore, actorUid: string, command: Command) {
  const creation = 'create' in command;
  const id = creation ? 'ord_' + command.create.operationId : command.orderId;
  const status = creation ? command.create.status : command.status;
  const operation = id + '_' + (creation ? 'alta' : status);
  const ref = doc(db, 'orders', id);
  const now = Date.now();
  const code = generateOrderCode(now);
  return transact(db, async tx => {
    const snapshot = await tx.get(ref);
    const current = snapshot.exists() ? orderSchema.parse({ ...snapshot.data(), id }) : null;
    let order: Order;
    if (creation) {
      const { operationId, ...input } = command.create;
      if (!operationId || !['pendiente', 'confirmado'].includes(status)) throw new Error('Alta inválida.');
      order = orderSchema.parse({
        ...input, id, code, lastOperation: operation, total: computeOrderTotal(input.items),
        stockDeducted: false, createdAt: now, updatedAt: now
      });
      if (current) {
        const entry = (await tx.get(doc(db, 'movements', operation))).data();
        if (entry?.to !== status || entry.actorUid !== actorUid ||
            ['customerName', 'customerPhone', 'channel', 'notes', 'items'].some(key =>
              JSON.stringify(current[key as keyof Order]) !== JSON.stringify(order[key as keyof Order]))) {
          throw new Error('Identificador ya usado para otro pedido. Revisa el historial.');
        }
        return current;
      }
    } else {
      if (!current) throw new Error('Pedido inexistente.');
      if (current.status === status) return current;
      if (!transitions[current.status].includes(status)) throw new Error('Transición de pedido inválida.');
      if (status === 'devuelto' && !command.received) throw new Error('Confirma la recepción física.');
      order = { ...current, status, lastOperation: operation, updatedAt: Math.max(now, current.updatedAt + 1) };
    }

    const deduct = status === 'confirmado' && !order.stockDeducted;
    const restore = (status === 'cancelado' || status === 'devuelto') && order.stockDeducted;
    if (status === 'entregado' && !order.stockDeducted) throw new Error('Reconcilia el inventario antes de entregar.');

    // Revalidar paquetes activos únicamente al crear o confirmar; al cancelar/devolver
    // se respeta el snapshot `components` del pedido histórico.
    const packages = new Map<string, CmsPackage>();
    const products = new Map<string, CmsProduct>();

    if (creation || deduct) {
      for (const item of order.items) {
        if (!item.packageId) continue;
        let pkg = packages.get(item.packageId);
        if (!pkg) {
          const pkgSnap = await tx.get(doc(db, 'packages', item.packageId));
          if (!pkgSnap.exists()) throw new Error('Paquete inexistente: ' + item.name);
          pkg = packageSchema.parse({ ...pkgSnap.data(), id: item.packageId });
          packages.set(item.packageId, pkg);
        }
        if (pkg.archived || !pkg.active) {
          throw new Error('Paquete inactivo o archivado: ' + item.name);
        }
        if (pkg.price !== item.price || packageLineName(pkg) !== item.name ||
            componentsKey(pkg.items) !== componentsKey(item.components ?? [])) {
          throw new Error('Paquete modificado (precio o composición): ' + item.name);
        }
      }
    }

    const readProduct = async (productId: string, label: string, expectedRetailPrice?: number) => {
      let parsed = products.get(productId);
      if (!parsed) {
        const snap = await tx.get(doc(db, 'products', productId));
        if (!snap.exists()) throw new Error('Producto inexistente: ' + label);
        parsed = cmsProductSchema.parse({ ...snap.data(), id: productId });
        products.set(productId, parsed);
      }
      if (creation || deduct) {
        if (!parsed.active) throw new Error('Producto inactivo: ' + parsed.name);
        if (expectedRetailPrice !== undefined && parsed.price !== expectedRetailPrice) {
          throw new Error('Producto con precio modificado: ' + label);
        }
      }
    };

    for (const item of order.items) {
      if (item.packageId) {
        for (const component of item.components ?? []) {
          await readProduct(component.productId, component.productId);
        }
      } else {
        await readProduct(item.productId, item.name, item.price);
      }
    }

    const changes: Changes = {};
    const stocks = deduct || restore
      ? computeStockAdjustments(products, order.items, deduct ? 'deduct' : 'restore')
      : new Map<string, number>();
    for (const [key, product] of products) {
      const stock = stocks.get(key) ?? product.stock;
      changes[key] = { before: product.stock, after: stock };
      if (stock !== product.stock) {
        const updated = cmsProductSchema.parse({
          ...product, stock, lastOperation: operation, updatedAt: Math.max(now, product.updatedAt + 1)
        });
        tx.set(doc(db, 'products', key), updated);
      }
    }
    order.stockDeducted = deduct || (order.stockDeducted && !restore);
    tx.set(ref, order);
    record(db, tx, actorUid, operation, creation ? 'alta' : status, changes, id, current?.status ?? null, status);
    if (stocks.size) invalidateCatalog(db, tx);
    return order;
  });
}

export async function saveOrder(db: Firestore, actorUid: string, command: Command) {
  const order = await applyOrder(db, actorUid, command);
  return { order, publication: await tryPublish(db, actorUid) };
}

export type InventoryReason = 'ajuste' | 'edición' | 'desactivar';

export async function saveInventory(db: Firestore, actorUid: string, product: CmsProduct,
  reason: InventoryReason, slide?: Featured | null) {
  const ref = doc(db, 'products', product.id);
  // La revisión evita que se active un paquete entre la consulta y la escritura.
  const revision = product.active ? undefined : (await getDocFromServer(syncRef(db))).data()?.revision ?? 0;
  if (!product.active) {
    const packages = await getDocsFromServer(collection(db, 'packages'));
    checkDeactivation(product.id, packages.docs.map(d => packageSchema.parse({ ...d.data(), id: d.id })));
  }
  const operation = 'inv_' + product.id + '_' + product.updatedAt;
  await transact(db, async tx => {
    if (revision !== undefined && ((await tx.get(syncRef(db))).data()?.revision ?? 0) !== revision) {
      throw new Error('El catálogo cambió. Revisa los paquetes activos y vuelve a intentarlo.');
    }
    const stored = await tx.get(ref);
    const before = stored.exists() ? cmsProductSchema.parse({ ...stored.data(), id: product.id }) : null;
    if (before?.lastOperation === operation) {
      const receipt = (await tx.get(doc(db, 'movements', operation))).data();
      const replay = cmsProductSchema.parse({ ...product, updatedAt: before.updatedAt, lastOperation: operation });
      if (receipt?.actorUid === actorUid && JSON.stringify(replay) === JSON.stringify(before)) return;
      throw new Error('El producto cambió. Revisa el inventario.');
    }
    const stale = before
      ? before.updatedAt !== product.updatedAt
      : product.updatedAt !== 0 || reason !== 'edición';
    if (stale) {
      throw new Error('El producto cambió. Recarga los datos antes de guardar.');
    }
    const next = cmsProductSchema.parse({
      ...product, lastOperation: operation, updatedAt: Math.max(Date.now(), product.updatedAt + 1)
    });
    const category = await tx.get(doc(db, 'categories', String(next.category)));
    if (!category.exists() || !cmsCategorySchema.safeParse({ ...category.data(), id: next.category }).success) {
      throw new Error('Categoría inválida o archivada para ' + next.id + ' (#' + next.category + ').');
    }
    let featured: Featured[] | undefined;
    if (slide !== undefined) {
      const meta = (await tx.get(syncRef(db))).data();
      const slides = meta?.featured ?? (await tx.get(doc(db, 'catalogs/storefront'))).data()?.featured ?? [];
      featured = slideSchema.array().parse(slides).filter(s => s.id !== next.id);
      if (slide && next.active) featured.push(slideSchema.parse(slide));
    }
    tx.set(ref, next);
    record(db, tx, actorUid, operation, before ? reason : 'alta producto',
      { [next.id]: { before: before?.stock ?? 0, after: next.stock } }, null, null, null);
    invalidateCatalog(db, tx, featured);
  });
}
