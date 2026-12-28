import assert from 'node:assert/strict';
import test from 'node:test';
import { localCatalog } from '../src/data/catalogo.ts';
import { parseCatalog } from '../src/data/schema.ts';

const images = new Set(localCatalog.products.map(p => p.img));
const parse = data => parseCatalog(data, images);

test('conserva el catálogo y permite publicar una lista vacía', () => {
  assert.deepEqual(parse(localCatalog), localCatalog);
  assert.deepEqual(parse({ ...localCatalog, products: [], featured: [] }).products, []);
});

for (const [name, edit] of Object.entries({
  'versión desconocida': c => c.version++,
  'ID repetido': c => c.products.push(c.products[0]),
  'ID reservado': c => c.products[0].id = '__proto__',
  'precio decimal': c => c.products[0].price = 1.25,
  'precio negativo': c => c.products[0].price = -1,
  'foto desconocida': c => c.products[0].img = 'missing',
  'categoría desconocida': c => c.products[0].category = 999,
  'icono desconocido': c => c.categories[0].icon = 'none',
  'categoría duplicada': c => c.categories.push(c.categories[0]),
  'destacado huérfano': c => c.featured[0].id = 'ghost',
  'carrusel sin productos destacados': c => c.featured = [],
  'texto vacío': c => c.products[0].desc = '  '
})) {
  test('rechaza ' + name, () => {
    const data = structuredClone(localCatalog);
    edit(data);
    assert.throws(() => parse(data));
  });
}
