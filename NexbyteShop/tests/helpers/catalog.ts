import type { Route } from '@playwright/test';
import { localCatalog } from '../../src/data/catalogo';

export const firestoreRoute = '**/documents:batchGet*';

function value(item: unknown): object {
  if (typeof item === 'string') return { stringValue: item };
  if (typeof item === 'boolean') return { booleanValue: item };
  if (typeof item === 'number') return { integerValue: String(item) };
  if (Array.isArray(item)) return { arrayValue: { values: item.map(value) } };
  return { mapValue: { fields: fields(item as object) } };
}

function fields(data: object): object {
  return Object.fromEntries(Object.entries(data).map(([key, item]) => [key, value(item)]));
}

export function respond(route: Route, catalog: object | null = localCatalog) {
  const gate = route.request().postData()?.includes('/documents/quotes/current');
  const name = 'projects/nexbyteshop-5e1a1/databases/(default)/documents/' + (gate ? 'quotes/current' : 'catalogs/storefront');
  const readTime = '2026-12-27T12:00:00.000Z';
  const response = catalog
    ? { found: { name, fields: fields(gate ? { revision: 1 } : { revision: 1, ...catalog }), createTime: readTime, updateTime: readTime }, readTime }
    : { missing: name, readTime };
  return route.fulfill({ json: [response] });
}
