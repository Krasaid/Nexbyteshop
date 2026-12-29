import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { localCatalog } from '../src/data/catalogo.ts';
import { commit, encode, fieldsOf, requireEmulator, snapshot } from '../scripts/firestore-local.mjs';
import { migrate, reconcile } from '../scripts/catalog-migration.mjs';
import { run } from '../scripts/firestore-ops.mjs';

const pack = obj => encode(obj).mapValue.fields;
const old = { ...localCatalog, products: localCatalog.products.map(({ available, ...p }, i) =>
  ({ ...p, stock: i, minStock: 1 })) };
const original = {
  'catalogs/storefront': pack(old),
  'audit/demo': { at: { timestampValue: '2026-12-01T00:00:00Z' } },
  'admins/demo': pack({ active: true }),
  'orders/demo': pack({ id: 'demo', code: 'NB-1', customerName: 'Prueba', customerPhone: '00000000',
    channel: 'tienda', status: 'pendiente', items: [{ productId: 'air', name: 'Air', quantity: 1, price: 1999 }],
    total: 1999, notes: '', stockDeducted: false, createdAt: 1, updatedAt: 1 })
};

test('no acepta proyectos reales ni hosts alternativos', () => {
  assert.throws(() => requireEmulator({ GCLOUD_PROJECT: 'nexbyteshop-5e1a1', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }));
  assert.throws(() => requireEmulator({ GCLOUD_PROJECT: 'demo-nexbyteshop', FIRESTORE_EMULATOR_HOST: 'example.org:8080' }));
});

test('impide asumir inventario parcial, referencias dudosas o pedidos sin conciliar', () => {
  assert.throws(() => migrate({ ...original, 'products/air': pack({ price: 1 }) }, 1));
  assert.throws(() => migrate({ ...original, 'orders/demo': pack({ id: 'demo' }) }, 1));
  assert.throws(() => migrate({ ...original, 'catalogs/storefront': pack({ ...old, categories: old.categories.slice(1) }) }, 1));
  const next = migrate(original, 1);
  const migrated = structuredClone(next);
  delete migrated['quotes/current'];
  assert.deepEqual(migrate(migrated, 1), next);
  const stale = structuredClone(next);
  stale['products/air'].lastOperation = encode('last');
  stale['movements/last'] = pack({ changes: { air: { after: 42 } } });
  assert.throws(() => reconcile(stale), /Saldo/);
  next['products/air'].price = encode(1234);
  assert.throws(() => reconcile(next), /Diferencia/);
});

test('respaldo, restauración, ensayo, migración y reversión exacta en emulador vacío', async () => {
  const dir = mkdtempSync(tmpdir() + '/nexbyte-');
  try {
    const file = dir + '/before.firestore-backup.json';
    const op = (name, ...flags) => run([name, '--file', file, ...flags]);
    assert.deepEqual(await snapshot(), {});
    await commit({}, original, true);
    assert.equal((await op('backup')).documents, 4);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    await assert.rejects(op('backup'), /EEXIST/);
    await assert.rejects(op('restore', '--apply'), /vacío/);
    await commit(await snapshot(), {}, true);
    const bad = dir + '/bad.json';
    writeFileSync(bad, readFileSync(file, 'utf8').replace('1999', '1998'));
    await assert.rejects(run(['restore', '--file', bad, '--apply']), /alterado/);
    assert.equal((await op('restore')).mode, 'dry-run');
    assert.deepEqual(await snapshot(), {});
    await op('restore', '--apply');
    const before = await snapshot();
    assert.deepEqual(fieldsOf(before), original);
    assert.equal((await op('migrate', '--dry-run')).writes, 18);
    assert.deepEqual(await snapshot(), before);
    await op('migrate', '--apply');
    assert.deepEqual(await run(['reconcile']), { revision: 0, products: 10, categories: 5 });
    const after = fieldsOf(await snapshot());
    const products = after['catalogs/storefront'].products.arrayValue.values;
    assert.equal(products[0].mapValue.fields.available.booleanValue, false);
    assert.ok(!/stock|minStock/i.test(JSON.stringify(products)));
    assert.deepEqual(after['orders/demo'], original['orders/demo']);
    await assert.rejects(op('migrate', '--apply'), /distinto/);
    await commit(await snapshot(), { ...after, 'audit/later': pack({ event: 'test' }) }, true);
    await assert.rejects(op('rollback', '--apply'), /distinto/);
    await commit(await snapshot(), after, true);
    await op('rollback', '--apply');
    assert.deepEqual(fieldsOf(await snapshot()), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('el respaldo incluye paquetes privados activos y archivados y restaura todos sus campos', async () => {
  const dir = mkdtempSync(tmpdir() + '/nexbyte-packages-');
  const file = dir + '/packages.firestore-backup.json';
  const before = fieldsOf(await snapshot());
  const pkg = {
    id: 'demo', name: 'Demo', price: 2500, tagline: 'Inicial', description: 'Paquete de prueba',
    recommended: false, cta: 'contenido', active: true, archived: false, updatedAt: 1,
    items: [{ productId: 'air', quantity: 2, suggestedResalePrice: 1500 }]
  };
  const data = {
    ...before,
    'packages/demo': pack(pkg),
    'packages/old': pack({ ...pkg, id: 'old', active: false, archived: true })
  };
  try {
    await commit(await snapshot(), data, true);
    assert.equal((await run(['backup', '--file', file])).documents, Object.keys(data).length);
    await commit(await snapshot(), {}, true);
    await run(['restore', '--file', file, '--apply']);
    assert.deepEqual(fieldsOf(await snapshot()), data);
  } finally {
    await commit(await snapshot(), before, true);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('conciliación admite catálogo anterior, paquetes y pedidos históricos con composición propia', () => {
  const { packages, ...legacy } = old;
  const fields = migrate({ ...original, 'catalogs/storefront': pack(legacy) }, 1);
  const pkg = {
    id: 'combo', name: 'Combo', price: 2100, tagline: 'Inicio', description: 'Ejemplo',
    active: true, recommended: false, cta: 'contenido', updatedAt: 1,
    items: [{ productId: 'braid', quantity: 1, suggestedResalePrice: 750 }]
  };
  assert.throws(() => migrate({ ...original, 'catalogs/storefront': pack({ ...old, packages: [pkg] }) }, 1));
  const catalog = fields['catalogs/storefront'];
  fields['packages/combo'] = pack({ ...pkg, archived: false });
  catalog.packages = encode([pkg]);
  assert.equal(reconcile(fields).products, 10);
  fields['orders/demo'].items = encode([{ productId: 'pkg:combo', packageId: 'combo', name: 'Paquete Combo',
    price: 1999, quantity: 1, components: [{ productId: 'braid', quantity: 2 }] }]);
  assert.equal(reconcile(fields).products, 10);
  fields['packages/combo'] = pack({ ...pkg, active: false, archived: true });
  assert.throws(() => reconcile(fields), /Diferencia/);
  catalog.packages = encode([]);
  assert.equal(reconcile(fields).products, 10);
  delete fields['packages/combo'];
  assert.throws(() => reconcile(fields), /Conciliar/);
});
