import { archiveCategory, writeCategory } from '../src/services/categories.ts';
import { tryPublish } from '../src/services/publish.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { writeBatch, increment, collection, getDocs, disableNetwork, enableNetwork, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

import { applyOrder, saveInventory, saveOrder } from '../src/services/inventory.ts';
import { buildStorefrontCatalog, orderItemFromPackage } from '../src/services/cms-logic.ts';
import { archivePackage, writePackage } from '../src/services/cms-packages.ts';
import { commitCatalog, readCatalogSource, publishCatalog } from '../src/services/publish.ts';
import { parseCatalog } from '../src/data/schema.ts';
import { localCatalog } from '../src/data/catalogo.ts';

const PROJECT_ID = 'demo-nexbyteshop';
let testEnv;

const validEntry = () => ({ action: 'create', entity: 'products', entityId: 'pulse', actorUid: 'admin-1', createdAt: serverTimestamp() });

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') }
  });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/admin-1'), { active: true });
    await setDoc(doc(db, 'admins/admin-2'), { active: false });
    await setDoc(doc(db, 'catalogs/storefront'), { version: 1 });
    await setDoc(doc(db, 'audit/seed'), { action: 'create', entity: 'products', entityId: 'pulse', actorUid: 'admin-1', createdAt: new Date(0) });
  });
});

test('público: lee el catálogo pero no lee ni escribe auditoría', async () => {
  await publishCatalog(adminDb(), 'admin-1');
  const db = testEnv.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(db, 'catalogs/storefront')));
  await assertFails(getDoc(doc(db, 'audit/seed')));
  await assertFails(setDoc(doc(db, 'audit/public'), validEntry()));
});

test('usuario sin rol admin o admin desactivado no puede crear ni leer auditoría', async () => {
  const userDb = testEnv.authenticatedContext('user-1').firestore();
  await assertFails(setDoc(doc(userDb, 'audit/user-1'), { ...validEntry(), actorUid: 'user-1' }));
  await assertFails(getDoc(doc(userDb, 'audit/seed')));

  const inactiveDb = testEnv.authenticatedContext('admin-2').firestore();
  await assertFails(setDoc(doc(inactiveDb, 'audit/admin-2'), { ...validEntry(), actorUid: 'admin-2' }));
  await assertFails(getDoc(doc(inactiveDb, 'audit/seed')));
});

test('admin: crea y lee entradas de auditoría válidas', async () => {
  const db = testEnv.authenticatedContext('admin-1').firestore();
  await assertSucceeds(setDoc(doc(db, 'audit/entry-1'), validEntry()));
  await assertSucceeds(getDoc(doc(db, 'audit/entry-1')));
});

test('admin: rechaza actorUid ajeno, campos extra, createdAt falso y valores fuera de rango', async () => {
  const db = testEnv.authenticatedContext('admin-1').firestore();
  const cases = [
    { ...validEntry(), actorUid: 'admin-2' },
    { ...validEntry(), extra: 'no permitido' },
    { ...validEntry(), createdAt: new Date(0) },
    { ...validEntry(), createdAt: 1000 },
    { action: 'create', entity: 'products', entityId: 'pulse', actorUid: 'admin-1' },
    { ...validEntry(), action: 'x'.repeat(81) },
    { ...validEntry(), entity: 'secrets' },
    { ...validEntry(), entityId: 'x'.repeat(121) }
  ];
  for (const [index, entry] of cases.entries()) {
    await assertFails(setDoc(doc(db, `audit/bad-${index}`), entry));
  }
});

test('admin: auditoría es append-only (sin update ni delete)', async () => {
  const db = testEnv.authenticatedContext('admin-1').firestore();
  await assertFails(updateDoc(doc(db, 'audit/seed'), { action: 'delete' }));
  await assertFails(deleteDoc(doc(db, 'audit/seed')));
});

test('publicación administrativa, lectura pública y aislamiento del inventario', async () => {
  const admin = testEnv.authenticatedContext('admin-1').firestore();
  const visitor = testEnv.unauthenticatedContext().firestore();
  const publicDoc = doc(visitor, 'catalogs/storefront');
  const categories = localCatalog.categories.map((c, order) => ({ ...c, order, updatedAt: 1 }));
  const products = localCatalog.products.slice(0, 3).map(({ available, ...p }, i) => ({
    ...p, stock: i === 0 ? 4 : 0, minStock: 2, active: i !== 2, updatedAt: 1
  }));
  const privateDoc = doc(admin, 'products/air');
  await testEnv.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const p of products) await setDoc(doc(db, 'products', p.id), p);
    for (const c of categories) await setDoc(doc(db, 'categories', String(c.id)), c);
    await setDoc(doc(db, 'catalogs/storefront'), { obsolete: true });
  });
  await assertFails(getDoc(doc(visitor, 'products/air')));
  await assertFails(setDoc(publicDoc, { version: 1 }));
  await assertFails(publishCatalog(testEnv.authenticatedContext('user-1').firestore(), 'user-1'));
  await publishCatalog(admin, 'admin-1');
  const published = buildStorefrontCatalog(categories, products, []);
  const { updatedAt, revision, ...result } = (await getDoc(publicDoc)).data();
  assert.equal(revision, 0);
  assert.ok(updatedAt.toMillis() > 0);
  assert.deepEqual(parseCatalog(result), published);
  assert.deepEqual(result.products.map(p => p.available), [true, false]);
  assert.ok(result.products.every(p => !('stock' in p) && !('minStock' in p)));
  assert.deepEqual((await getDoc(privateDoc)).data(), products[0]);
  for (const p of products) await saveInventory(admin, 'admin-1', { ...p, active: false }, 'desactivar');
  await publishCatalog(admin, 'admin-1');
  assert.deepEqual((await getDoc(publicDoc)).data().products, []);
});

const adminDb = () => testEnv.authenticatedContext('admin-1').firestore();
const get = async (db, path) => (await getDoc(doc(db, path))).data();
const count = async (db, path) => (await getDocs(collection(db, path))).size;
const stock = async db => (await get(db, 'products/air')).stock;
const run = (db, command) => applyOrder(db, 'admin-1', command);
const item = (productId = 'air', quantity = 1) => ({
  productId, name: productId, price: productId === 'air' ? 1999 : 750, quantity
});
const create = (operationId, status = 'confirmado', items = [item()]) => ({
  create: { operationId, status, customerName: 'Prueba', customerPhone: '77777777', notes: '', channel: 'whatsapp', items }
});
const cancel = { orderId: 'ord_a', status: 'cancelado' };

async function inventory() {
  await testEnv.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const { available, ...product } of localCatalog.products.slice(0, 2)) {
      await setDoc(doc(db, 'products', product.id), { ...product, stock: 1, minStock: 1, active: true, updatedAt: 1 });
      const c = localCatalog.categories.find(c => c.id === product.category);
      await setDoc(doc(db, 'categories', String(c.id)), c);
    }
  });
  return adminDb();
}

test('dos cancelaciones simultáneas y otra repetida reponen una sola vez', async () => {
  const db = await inventory();
  await run(db, create('a'));
  await Promise.all([run(db, cancel), run(adminDb(), cancel)]);
  await run(db, cancel);
  assert.equal(await stock(db), 1);
  assert.equal(await count(db, 'movements'), 2);
});

test('dos pedidos compiten por la última unidad', async () => {
  const db = await inventory();
  const outcomes = await Promise.allSettled([run(db, create('a')), run(adminDb(), create('b'))]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.match(outcomes.find(x => x.status === 'rejected').reason.message, /insuficiente/);
  assert.equal(await stock(db), 0);
  assert.equal(await count(db, 'orders'), 1);
  assert.equal(await count(db, 'movements'), 1);
});

test('doble clic y reintento desde otra sesión tras perder la respuesta', async () => {
  const db = await inventory();
  const results = await Promise.all([run(db, create('a')), run(adminDb(), create('a'))]);
  assert.equal(results[0].code, results[1].code);
  assert.equal((await run(adminDb(), create('a'))).code, results[0].code);
  await assert.rejects(run(db, create('a', 'pendiente')), /ya usado/);
  assert.equal(await count(db, 'orders'), 1);
  assert.equal(await count(db, 'movements'), 1);
  assert.equal(await stock(db), 0);
});

test('un faltante en una orden múltiple revierte todo', async () => {
  const db = await inventory();
  await assert.rejects(run(db, create('a', 'confirmado', [item(), item('braid', 2)])), /insuficiente/);
  assert.equal(await stock(db), 1);
  assert.equal(await count(db, 'movements'), 0);
  assert.equal(await count(db, 'orders'), 0);
});

test('pendiente no descuenta, entrega no cancela y devolución física se aplica una vez', async () => {
  const db = await inventory();
  const { id: orderId } = await run(db, create('a', 'pendiente'));
  assert.equal(await stock(db), 1);
  await assert.rejects(run(db, { orderId, status: 'entregado' }), /inválida/);
  await run(db, { orderId, status: 'confirmado' });
  await run(db, { orderId, status: 'entregado' });
  await assert.rejects(run(db, cancel), /inválida/);
  await assert.rejects(run(db, { orderId, status: 'devuelto' }), /física/);
  assert.equal(await stock(db), 0);
  const command = { orderId, status: 'devuelto', received: true };
  await run(db, command);
  await run(db, command);
  assert.equal(await stock(db), 1);
  assert.equal(await count(db, 'movements'), 4);
  await assert.rejects(run(db, { orderId, status: 'confirmado' }), /inválida/);
});

test('movimiento auténtico, inmutable y obligatorio para pedidos y productos', async () => {
  const db = await inventory();
  await run(db, create('a'));
  const ref = doc(db, 'movements/ord_a_alta');
  const m = (await getDoc(ref)).data();
  assert.deepEqual(m.changes.air, { before: 1, after: 0 });
  assert.equal(m.actorUid, 'admin-1');
  assert.equal(m.orderId, 'ord_a');
  assert.ok(m.createdAt.toMillis() > 0);
  await assertFails(deleteDoc(ref));
  await assertFails(updateDoc(ref, { reason: 'otro' }));
  await assertFails(deleteDoc(doc(db, 'orders/ord_a')));
  await assertFails(updateDoc(doc(db, 'orders/ord_a'), { status: 'cancelado' }));
  await assertFails(updateDoc(doc(db, 'products/air'), { stock: -1 }));
  await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'movements/ord_a_alta')));
  await assertFails(applyOrder(db, 'otro', cancel));
  assert.equal(await stock(db), 0);
});

test('dos publicaciones concurrentes y una antigua tras otra revisión', async () => {
  const db = await inventory();
  const old = await readCatalogSource(db);
  await run(db, create('a'));
  await Promise.all([publishCatalog(db, 'admin-1'), publishCatalog(adminDb(), 'admin-1')]);
  await assert.rejects(commitCatalog(db, old, 'admin-1'), /cambió/);
  const current = await get(db, 'catalogs/storefront');
  assert.equal(current.revision, 1);
  assert.equal(current.products.find(p => p.id === 'air').available, false);
});

test('fallo posterior al guardado permite reintentar solo publicación', async () => {
  const db = await inventory();
  await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'categories/3'), { name: 'Inválido' }));
  const result = await saveOrder(db, 'admin-1', create('a'));
  assert.equal(result.publication, 'pending');
  assert.equal((await get(db, 'sync/catalog')).published, undefined);
  await testEnv.withSecurityRulesDisabled(ctx => deleteDoc(doc(ctx.firestore(), 'categories/3')));
  await publishCatalog(adminDb(), 'admin-1');
  assert.equal((await get(db, 'sync/catalog')).published, 1);
  assert.equal(await count(db, 'orders'), 1);
  assert.equal(await count(db, 'movements'), 1);
  assert.equal(await stock(db), 0);
});

test('ajuste manual auditable, sin saldos negativos ni ediciones obsoletas', async () => {
  const db = await inventory();
  const air = await get(db, 'products/air');
  await assert.rejects(saveInventory(db, 'admin-1', { ...air, stock: -1 }, 'ajuste'));
  await saveInventory(db, 'admin-1', { ...air, stock: 4 }, 'ajuste');
  const changed = await get(db, 'products/air');
  const event = await get(db, 'movements/' + changed.lastOperation);
  assert.equal(event.reason, 'ajuste');
  assert.equal(event.orderId, null);
  assert.deepEqual(event.changes.air, { before: 1, after: 4 });
  await assert.rejects(saveInventory(db, 'admin-1', air, 'edición'), /cambió/);
  assert.equal(await stock(db), 4);
  assert.equal(await count(db, 'movements'), 1);
});

test('varios productos se confirman juntos y se reponen juntos', async () => {
  const db = await inventory();
  await run(db, create('a', 'confirmado', [item(), item('braid')]));
  const event = await get(db, 'movements/ord_a_alta');
  assert.deepEqual(event.changes.braid, { before: 1, after: 0 });
  await run(db, cancel);
  assert.equal((await get(db, 'products/braid')).stock, 1);
  assert.equal(await stock(db), 1);
});

test('la publicación inicial funciona si falta el documento público', async () => {
  const db = await inventory();
  await testEnv.withSecurityRulesDisabled(ctx => deleteDoc(doc(ctx.firestore(), 'catalogs/storefront')));
  await publishCatalog(db, 'admin-1');
  assert.equal((await get(db, 'catalogs/storefront')).products.length, 2);
});

test('desconectar después del commit y reintentar tras reconectar mantiene la clave', async () => {
  const db = await inventory();
  const command = create('red');
  const order = await run(db, command);
  await disableNetwork(db);
  try {
    await assert.rejects(publishCatalog(db, 'admin-1'));
  } finally {
    await enableNetwork(db);
  }
  const result = await saveOrder(db, 'admin-1', command);
  assert.equal(result.order.id, order.id);
  assert.equal(result.publication, 'published');
  assert.equal(await count(db, 'orders'), 1);
  assert.equal(await count(db, 'movements'), 1);
  assert.equal(await stock(db), 0);
});

test('edición anterior a la venta no sobrescribe el descuento', async () => {
  const db = await inventory();
  const product = await get(db, 'products/air');
  await run(db, create('a'));
  await assert.rejects(saveInventory(db, 'admin-1', { ...product, price: 1 }, 'edición'), /cambió/);
  assert.equal(await stock(db), 0);
});

test('alta de producto, reintento de ajuste y retirada conservan las existencias', async () => {
  const db = await inventory();
  const copy = { ...await get(db, 'products/air'), id: 'nuevo', updatedAt: 0 };
  await saveInventory(db, 'admin-1', copy, 'edición', null);
  const updated = { ...await get(db, 'products/nuevo'), stock: 5 };
  await saveInventory(db, 'admin-1', updated, 'ajuste');
  await saveInventory(db, 'admin-1', updated, 'ajuste');
  const product = await get(db, 'products/nuevo');
  await saveInventory(db, 'admin-1', { ...product, active: false }, 'desactivar', null);
  await publishCatalog(db, 'admin-1');
  assert.equal((await get(db, 'products/nuevo')).stock, 5);
  assert.equal((await get(db, 'catalogs/storefront')).products.some(p => p.id === 'nuevo'), false);
  assert.equal(await count(db, 'movements'), 3);
});

test('la suma de líneas repetidas no permite saldos negativos', async () => {
  const db = await inventory();
  await assert.rejects(run(db, create('a', 'confirmado', [item(), item()])), /insuficiente/);
  assert.equal(await stock(db), 1);
  assert.equal(await count(db, 'movements'), 0);
});

test('cancelar un pendiente sin descuento no aumenta stock', async () => {
  const db = await inventory();
  await run(db, create('a', 'pendiente'));
  await run(db, cancel);
  assert.equal(await stock(db), 1);
  await assert.rejects(run(db, { orderId: 'ord_a', status: 'confirmado' }), /inválida/);
});

test('dos administradores guardan ventas distintas sin perder revisiones', async () => {
  const db = await inventory();
  const other = testEnv.authenticatedContext('admin-3', { admin: true }).firestore();
  await Promise.all([
    run(db, create('a')),
    applyOrder(other, 'admin-3', create('b', 'confirmado', [item('braid')]))
  ]);
  await publishCatalog(db, 'admin-1');
  const catalog = await get(db, 'catalogs/storefront');
  assert.equal(catalog.revision, 2);
  assert.ok(catalog.products.every(p => !p.available));
  assert.equal((await get(db, 'movements/ord_b_alta')).actorUid, 'admin-3');
});

test('una consulta pendiente no publica ni descuenta y confirmar dos veces descuenta una vez', async () => {
  const db = await inventory();
  const { order } = await saveOrder(db, 'admin-1', create('a', 'pendiente'));
  assert.equal(await stock(db), 1);
  assert.equal(await get(db, 'sync/catalog'), undefined);
  assert.deepEqual(await get(db, 'catalogs/storefront'), { version: 1 });
  const confirm = { orderId: order.id, status: 'confirmado' };
  await Promise.all([run(db, confirm), run(adminDb(), confirm)]);
  assert.equal(await stock(db), 0);
  assert.equal(await count(db, 'movements'), 2);
});

test('las reglas bloquean la escritura directa del catálogo sin cerrar la revisión', async () => {
  const db = await inventory();
  await run(db, create('a'));
  await assertFails(setDoc(doc(db, 'catalogs/storefront'), { revision: 1, updatedAt: serverTimestamp() }));
  await publishCatalog(db, 'admin-1');
  await assertFails(setDoc(doc(db, 'catalogs/storefront'), { revision: 0, updatedAt: serverTimestamp() }));
  assert.equal((await get(db, 'catalogs/storefront')).revision, 1);
});

test('revocar la cuenta bloquea aun con un token administrativo vigente', async () => {
  const db = testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
  await assertSucceeds(getDocs(collection(db, 'orders')));
  await testEnv.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'admins/admin-1'), { active: false }));
  await assertFails(getDocs(collection(db, 'orders')));
  await assertFails(getDoc(doc(db, 'products/air')));
  await assertFails(getDoc(doc(db, 'sync/catalog')));
  await assertFails(setDoc(doc(db, 'audit/revoked'), validEntry()));
});

test('documento de administrador incompleto no da acceso', async () => {
  await testEnv.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'admins/incomplete'), {}));
  await assertFails(getDocs(collection(testEnv.authenticatedContext('incomplete').firestore(), 'products')));
});

test('un visitante o usuario normal solo puede consultar el documento público', async () => {
  await publishCatalog(adminDb(), 'admin-1');
  for (const db of [testEnv.unauthenticatedContext().firestore(), testEnv.authenticatedContext('visitor').firestore()]) {
    await assertSucceeds(getDoc(doc(db, 'catalogs/storefront')));
    for (const path of ['admins', 'categories', 'orders', 'products', 'audit', 'movements', 'catalogs', 'sync']) {
      await assertFails(getDocs(collection(db, path)));
      await assertFails(setDoc(doc(db, path, 'visitor'), { active: true }));
    }
  }
});

test('dos publicaciones de una revisión generan una sola entrada de auditoría', async () => {
  const db = await inventory();
  await publishCatalog(db, 'admin-1');
  await publishCatalog(db, 'admin-1');
  const entries = (await getDocs(collection(db, 'audit'))).docs.map(d => d.data()).filter(d => d.action === 'publish');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].entityId, 'storefront-0');
  assert.equal(entries[0].actorUid, 'admin-1');
  assert.ok(entries[0].createdAt.toMillis() > 0);
});

test('precios y revisiones coinciden con títulos automáticos, explícitos y retirados', async () => {
  const db = await inventory();
  let revision = 0;
  for (const length of [70, 71, 120]) {
    for (const explicit of [false, true, false]) {
      const name = 'Á'.repeat(length);
      const product = { ...await get(db, 'products/air'), name, price: 1200 + ++revision };
      const slide = explicit ? { id: 'air', title: 'Oferta', tag: 'Nuevo', subtitle: 'Prueba' } : null;
      await saveInventory(db, 'admin-1', product, 'edición', slide);
      await publishCatalog(db, 'admin-1');
      const catalog = await get(db, 'catalogs/storefront');
      const published = catalog.products.find(p => p.id === 'air');
      assert.equal(published.price, (await get(db, 'products/air')).price);
      assert.equal(published.name, name);
      assert.equal(catalog.featured[0].title, explicit ? 'Oferta' : name.slice(0, 70));
      assert.equal(catalog.revision, revision);
      assert.equal((await get(db, 'sync/catalog')).published, revision);
    }
  }
});

test('categorías simultáneas conservan ambos nombres y el archivo no reutiliza IDs', async () => {
  const db = await inventory();
  const category = { id: 20, name: 'Audio', icon: 'box', order: 0, updatedAt: 0 };
  await Promise.all(['A', 'B'].map(name => writeCategory(adminDb(), 'admin-1', { ...category, name }, true)));
  const names = await Promise.all([20, 21].map(async id => (await get(db, 'categories/' + id)).name));
  assert.deepEqual(names.sort(), ['A', 'B']);
  await archiveCategory(db, 'admin-1', 20);
  await writeCategory(db, 'admin-1', category, true);
  assert.equal((await get(db, 'categories/22')).name, 'Audio');
  assert.equal((await get(db, 'categories/20')).archived, true);
});

test('asignar y archivar simultáneamente no permite referencias huérfanas', async () => {
  const db = await inventory();
  await writeCategory(db, 'admin-1', { id: 20, name: 'Audio', icon: 'box', order: 0, updatedAt: 0 }, true);
  const air = await get(db, 'products/air');
  await assert.rejects(saveInventory(db, 'admin-1', { ...air, category: 99 }, 'edición'), /air.*99/);
  const results = await Promise.allSettled([
    archiveCategory(db, 'admin-1', 20),
    saveInventory(adminDb(), 'admin-1', { ...air, category: 20 }, 'edición')
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await publishCatalog(db, 'admin-1');
  assert.equal((await get(db, 'catalogs/storefront')).products.length, 2);
});

test('alta guardada con publicación pendiente conserva catálogo y reintento único', async () => {
  const db = await inventory();
  await publishCatalog(db, 'admin-1');
  const previous = await get(db, 'catalogs/storefront');
  const air = await get(db, 'products/air');
  const change = category => testEnv.withSecurityRulesDisabled(ctx =>
    updateDoc(doc(ctx.firestore(), 'products/air'), { category }));
  await change(99);
  await saveInventory(db, 'admin-1', { ...air, id: 'nuevo', updatedAt: 0 }, 'edición', null);
  assert.equal(await tryPublish(db, 'admin-1'), 'pending');
  await assert.rejects(publishCatalog(db, 'admin-1'), /air.*99/);
  assert.deepEqual(await get(db, 'catalogs/storefront'), previous);
  await change(air.category);
  const beforeRetry = await count(db, 'audit');
  for (let i = 0; i < 2; i++) assert.equal(await tryPublish(db, 'admin-1'), 'published');
  assert.equal(await count(db, 'movements'), 1);
  assert.equal(await count(db, 'products'), 3);
  assert.equal((await get(db, 'catalogs/storefront')).revision, 1);
  assert.equal(await count(db, 'audit'), beforeRetry + 1);
});

test('el precio pendiente suspende la cotización incluso para el administrador y se recupera al publicar', async () => {
  const db = await inventory();
  const visitor = testEnv.unauthenticatedContext().firestore();
  const gate = doc(visitor, 'quotes/current');
  await assertFails(getDoc(gate));
  await publishCatalog(db, 'admin-1');
  assert.deepEqual((await getDoc(gate)).data(), { revision: 0 });
  await assertFails(setDoc(gate, { revision: 1 }));
  await assertFails(getDocs(collection(visitor, 'quotes')));
  const air = await get(db, 'products/air');
  await saveInventory(db, 'admin-1', { ...air, price: 2222 }, 'edición');
  await assertFails(getDoc(gate));
  await assertFails(getDoc(doc(db, 'quotes/current')));
  await assertFails(setDoc(doc(db, 'quotes/current'), { revision: 1 }));
  assert.equal((await get(visitor, 'catalogs/storefront')).products.find(p => p.id === 'air').price, air.price);
  await publishCatalog(db, 'admin-1');
  assert.deepEqual((await getDoc(gate)).data(), { revision: 1 });
  assert.equal((await get(visitor, 'catalogs/storefront')).products.find(p => p.id === 'air').price, 2222);
});

test('no expone un catálogo legado sin revisión publicada durante la reversión', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'catalogs/storefront')));
  await assertFails(getDoc(doc(db, 'quotes/current')));
});

test('paquetes en CMS/Firestore: inventario compartido, archivo histórico y aislamiento de costos', async () => {
  const db = await inventory();
  // Dar 5 unidades de air y 5 de braid con costo interno privado
  const air = { ...await get(db, 'products/air'), stock: 5, cost: 600 };
  const braid = { ...await get(db, 'products/braid'), stock: 5, cost: 200 };
  await saveInventory(db, 'admin-1', air, 'ajuste');
  await saveInventory(db, 'admin-1', braid, 'ajuste');

  const pkgA = {
    id: 'pack-a',
    name: 'Pack A',
    price: 3500,
    tagline: 'Inicio',
    description: 'Incluye air y braid',
    cta: 'contenido',
    recommended: true,
    items: [
      { productId: 'air', quantity: 2, suggestedResalePrice: 1200 },
      { productId: 'braid', quantity: 3, suggestedResalePrice: 500 }
    ],
    active: true,
    archived: false,
    updatedAt: 0
  };
  const pkgB = {
    ...pkgA,
    id: 'pack-b',
    name: 'Pack B',
    recommended: false,
    items: [{ productId: 'braid', quantity: 3, suggestedResalePrice: 500 }]
  };

  await writePackage(db, 'admin-1', pkgA, true);
  await writePackage(db, 'admin-1', pkgB, true);

  const hide = { ...await get(db, 'products/braid'), active: false };
  for (const action of ['edición', 'desactivar']) {
    await assert.rejects(saveInventory(db, 'admin-1', hide, action), /Pack A, Pack B/);
  }
  assert.equal((await get(db, 'products/braid')).active, true);
  // Visitante no puede leer paquetes privados ni productos con costo, solo catalogs/storefront limpio
  const visitor = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(visitor, 'packages/pack-a')));
  const storefront = (await getDoc(doc(visitor, 'catalogs/storefront'))).data();
  assert.equal(storefront.packages.length, 2);
  assert.ok(storefront.packages.every(p => !('archived' in p) && !('cost' in p)));
  assert.ok(storefront.products.every(p => !('cost' in p) && !('stock' in p)));

  // Reglas bloquean fuga de campos privados/archived en catalogs/storefront
  await assertFails(setDoc(doc(db, 'catalogs/storefront'), {
    ...storefront,
    packages: [{ ...storefront.packages[0], archived: false }]
  }));

  // Dos paquetes que comparten `braid` (3 + 3 = 6 > stock 5) deben fallar atómicamente
  await assert.rejects(
    run(db, create('shared-fail', 'confirmado', [orderItemFromPackage(pkgA, 1), orderItemFromPackage(pkgB, 1)])),
    /insuficiente/
  );
  assert.equal(await stock(db), 5);

  // Pedido válido con paquete ($35) + producto ($7.50) descuenta 2 air y 4 braid
  const { id: orderId, total } = await run(db, create('pack-ok', 'confirmado', [
    orderItemFromPackage(pkgA, 1),
    item('braid', 1)
  ]));
  assert.equal(total, 4250);
  assert.equal((await get(db, 'products/air')).stock, 3);
  assert.equal((await get(db, 'products/braid')).stock, 1);

  // Archivar paquete conserva pedidos históricos y permite cancelar concurrentemente una sola vez
  await archivePackage(db, 'admin-1', 'pack-a');
  const archived = await get(db, 'packages/pack-a');
  await assert.rejects(writePackage(db, 'admin-1', { ...archived, name: 'Alterado' }, false), /El paquete cambió/);
  // Verificar por separado la regla aunque la aplicación ya rechace el cambio.
  const edit = writeBatch(db);
  edit.update(doc(db, 'packages/pack-a'), { name: 'Alterado' });
  edit.update(doc(db, 'sync/catalog'), { revision: increment(1) });
  await assertFails(edit.commit());
  assert.deepEqual(await get(db, 'packages/pack-a'), archived);
  await Promise.all([run(db, { orderId, status: 'cancelado' }), run(adminDb(), { orderId, status: 'cancelado' })]);
  assert.equal((await get(db, 'products/air')).stock, 5);
  assert.equal((await get(db, 'products/braid')).stock, 5);
});

test('un paquete archivado deja de bloquear la desactivación del producto', async () => {
  const db = await inventory();
  const pkg = { id: 'combo', name: 'Combo', price: 1200, active: true, updatedAt: 0,
    items: [{ productId: 'air', quantity: 1, suggestedResalePrice: 1999 }] };
  await writePackage(db, 'admin-1', pkg, true);
  const hidden = { ...await get(db, 'products/air'), active: false };
  await assert.rejects(saveInventory(db, 'admin-1', hidden, 'desactivar'), /Combo/);
  await archivePackage(db, 'admin-1', pkg.id);
  await saveInventory(db, 'admin-1', hidden, 'desactivar');
  assert.equal((await get(db, 'products/air')).active, false);
});

test('solo el administrador activo puede crear y modificar pedidos con su movimiento', async () => {
  const admin = await inventory();
  const blocked = [
    [testEnv.unauthenticatedContext().firestore(), 'invitado'],
    [testEnv.authenticatedContext('cliente').firestore(), 'cliente'],
    [testEnv.authenticatedContext('admin-2', { admin: true }).firestore(), 'admin-2']
  ];
  const id = 'ord_permisos';
  const initial = {
    id, code: 'NB-PERMISOS', customerName: 'Demo', customerPhone: '00000000', notes: '',
    channel: 'tienda', status: 'pendiente', items: [item()], total: 1999,
    stockDeducted: false, createdAt: 1, updatedAt: 1
  };
  function write(db, uid, creating) {
    const reason = creating ? 'alta' : 'cancelado';
    const lastOperation = id + '_' + reason;
    const batch = writeBatch(db);
    const ref = doc(db, 'orders', id);
    if (creating) batch.set(ref, { ...initial, lastOperation });
    else batch.update(ref, { status: 'cancelado', updatedAt: 2, lastOperation });
    batch.set(doc(db, 'movements', lastOperation), {
      actorUid: uid, createdAt: serverTimestamp(), reason, changes: { air: { before: 1, after: 1 } },
      orderId: id, from: creating ? null : 'pendiente', to: creating ? 'pendiente' : 'cancelado',
      physicallyReceived: false
    });
    return batch.commit();
  }
  for (const creating of [true, false]) {
    for (const [db, uid] of blocked) {
      await assertFails(write(db, uid, creating));
      await assertFails(getDoc(doc(db, 'orders', id)));
    }
    await assertSucceeds(write(admin, 'admin-1', creating));
    assert.equal((await get(admin, 'orders/' + id)).status, creating ? 'pendiente' : 'cancelado');
  }
  assert.equal(await count(admin, 'movements'), 2);
});

test('la publicación retira y vuelve a ofrecer el paquete cuando alcanza el stock real', async () => {
  const db = await inventory();
  const visitor = testEnv.unauthenticatedContext().firestore();
  const pkg = { id: 'par', name: 'Par', price: 2900, active: true, updatedAt: 0,
    items: [{ productId: 'air', quantity: 2, suggestedResalePrice: 1999 }] };
  assert.equal(await writePackage(db, 'admin-1', pkg, true), 'published');
  const catalog = () => get(visitor, 'catalogs/storefront');
  assert.deepEqual((await catalog()).packages, []);
  await saveInventory(db, 'admin-1', { ...await get(db, 'products/air'), stock: 2 }, 'ajuste');
  await publishCatalog(db, 'admin-1');
  assert.equal((await catalog()).packages[0].id, 'par');
  await run(db, create('venta'));
  await publishCatalog(db, 'admin-1');
  assert.deepEqual((await catalog()).packages, []);
  assert.equal((await catalog()).products.find(p => p.id === 'air').available, true);
  await run(db, { orderId: 'ord_venta', status: 'cancelado' });
  await publishCatalog(db, 'admin-1');
  assert.equal((await catalog()).packages[0].id, 'par');
});
