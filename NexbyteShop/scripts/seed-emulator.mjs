import { buildStorefrontCatalog } from '../src/services/cms-logic.ts';
import assert from 'node:assert/strict';
import { localCatalog } from '../src/data/catalogo.ts';

const project = process.env.GCLOUD_PROJECT || 'demo-nexbyteshop';
const firestore = `http://127.0.0.1:${process.env.FIRESTORE_EMULATOR_PORT ?? 8080}/v1/projects/${project}/databases/(default)/documents`;
const auth = `http://127.0.0.1:${process.env.FIREBASE_AUTH_EMULATOR_PORT ?? 9099}/identitytoolkit.googleapis.com/v1`;
export const admin = { email: 'admin@nexbyteshop.test', password: 'nexbyteshop-dev' };

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const body = await response.text();
  assert(response.ok, `${options.method ?? 'GET'} ${url} falló (${response.status}): ${body}`);
  return body ? JSON.parse(body) : null;
}

function toValue(value) {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  if (value && typeof value === 'object') {
    return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toValue(item)])) } };
  }
  return { nullValue: null };
}

function toFields(object) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, toValue(value)]));
}

async function writeDocument(collection, id, data) {
  const path = collection ? `${collection}/${id}` : id;
  await request(`${firestore}/${path}?currentDocument.exists=false`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: toFields(data) })
  });
}

async function ensureAdminUser() {
  const existing = await request(`${auth}/accounts:signInWithPassword?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: admin.password, returnSecureToken: true })
  }).catch(() => null);
  if (existing?.localId) return existing.localId;
  const created = await request(`${auth}/accounts:signUp?key=fake-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: admin.password, returnSecureToken: true })
  });
  return created.localId;
}

const now = Date.now();
const categories = localCatalog.categories.map((category, index) => ({
  ...category,
  order: index,
  updatedAt: now
}));
const products = localCatalog.products.map(({ available: _available, ...product }) => ({
  ...product,
  stock: 10,
  minStock: 3,
  active: true,
  updatedAt: now
}));

for (const category of categories) await writeDocument('categories', String(category.id), category);
for (const product of products) await writeDocument('products', product.id, product);
await writeDocument(null, 'catalogs/storefront', {
  ...buildStorefrontCatalog(categories, products, localCatalog.featured),
  updatedAt: now,
  revision: 0
});
await writeDocument(null, 'sync/catalog', { revision: 0, published: 0, featured: localCatalog.featured });
await writeDocument(null, 'quotes/current', { revision: 0 });

export const uid = await ensureAdminUser();
await writeDocument('admins', uid, { email: admin.email, active: true });

console.log(`Emulador poblado (${project}): ${categories.length} categorías, ${products.length} productos y catalogs/storefront.`);
