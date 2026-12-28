# Repository Guidelines

## Project Structure

NexbyteShop es una tienda estática construida con Astro (salida estática en `dist/`) y una isla de React. Firebase Hosting publica `dist/` en el sitio `nexbyteshop.web.app` (proyecto `nexbyteshop-5e1a1`, target `tienda`).

- `src/pages/index.astro` es la única página; `src/layouts/StoreLayout.astro` define el documento y los metadatos.
- `src/components/` contiene los componentes React: `Storefront` (estado de UI, toast), `Header`, `Hero`, `Catalog`, `Panel` y `WhatsApp`.
- `src/stores/shop.ts` guarda carrito, favoritos y catálogo con Zustand y persiste carrito/favoritos en `localStorage` (`nexbyte.cart`, `nexbyte.fav`).
- `src/data/catalogo.ts` define productos, categorías, destacados y datos de contacto; `src/data/schema.ts` los valida con Zod. Las fotos WebP viven en `public/img/`.
- `src/services/firebase.ts` y `src/services/analytics.ts` inicializan Firebase y registran eventos de Analytics (`view_item`, `add_to_cart`, `begin_checkout`, `search`, etc.).
- `src/styles/store.css` contiene los tokens y estilos de la tienda; Tailwind 4 se importa sin Preflight para conservar las métricas visuales.
- `src/types/shop.ts` y `src/utils/shop.ts` reúnen tipos y utilidades puras.
- `public/` sirve directamente `logo.svg`, `inter.woff2`, `OFL.txt` e `img/`.

## Development Commands

Ejecuta los comandos desde `NexbyteShop/`, junto a `package.json` y `firebase.json`.

- `npm ci` instala dependencias desde el lockfile.
- `npm run dev` levanta Astro en desarrollo.
- `npm run check` ejecuta `typecheck`, `test:catalog`, `build` y `verify`.
- `npm run test:e2e` corre Playwright (`tests/storefront.spec.ts`) contra la compilación en el puerto 4384.
- `npm run verify` valida catálogo, imágenes, configuración de Hosting y el HTML generado en `dist/`.

## Coding Style and Catalog Conventions

Usa dos espacios, comillas simples, punto y coma y nombres camelCase. Mantén los textos de la tienda en español salvadoreño. TypeScript es estricto (`astro check`). No hay formateador ni linter configurados.

Mantén los IDs de producto únicos y estables. Guarda los precios en centavos enteros de USD (`850` significa $8.50). Para `img: 'cable-2m'`, debe existir `public/img/cable-2m.webp`. Conserva al menos un producto destacado. Si cambia la primera diapositiva, actualiza la precarga y la imagen inicial en `src/layouts/StoreLayout.astro`.

## Testing Guidelines

Ejecuta `npm run check` y `npm run test:e2e` antes de enviar cambios. Amplía las aserciones de `scripts/verificar.mjs` para nuevas reglas de catálogo o activos, y `tests/catalog.test.mjs` para validaciones del esquema.

En móvil y escritorio, agrega dos productos, cambia cantidades, guarda un favorito y recarga: el carrito y el favorito deben persistir. Revisa el mensaje de WhatsApp y los totales sin enviarlo. Las pruebas e2e bloquean peticiones externas a Firebase/GTM; no dependen de red.

## Commits and Pull Requests

El repositorio aún no tiene commits. Usa asuntos breves en imperativo (por ejemplo `Fix cart totals after quantity changes`). En pull requests, explica el cambio, vincula incidencias, informa resultados de verificación y adjunta capturas móvil y escritorio si hay cambios visuales.
