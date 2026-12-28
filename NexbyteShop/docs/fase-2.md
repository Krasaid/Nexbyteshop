# Fase 2 — Datos de Firestore y autenticación

Esta fase queda repartida: la capa de datos de Firestore (catálogo publicado y emulador) y las reglas se documentan aquí; el CMS administrativo y Cloudflare R2 los trabaja otro equipo.

## Qué entra

- `firebase.json` declara el archivo de reglas `firestore.rules` y los emuladores de Auth (9099) y Firestore (8080) con el proyecto demo `demo-nexbyteshop`.
- La tienda lee `catalogs/storefront` desde Firestore cuando `PUBLIC_CATALOG_SOURCE` es `firestore` (producción) o `emulator` (desarrollo). Si el documento no existe, está en caché o no cumple el esquema, sigue mostrando el catálogo local sin avisos de error.
- `src/services/catalog.ts` descarta el campo `updatedAt` que añade el CMS al publicar el catálogo antes de validarlo con `catalogSchema`.
- `scripts/seed-emulator.mjs` puebla el emulador con las categorías, productos, el catálogo `catalogs/storefront` y un administrador de prueba (`admin@nexbyteshop.test` / `nexbyteshop-dev`).

## Comandos

| Comando | Uso |
|---|---|
| `npm run emulator` | Levanta Auth y Firestore en modo emulador (`demo-nexbyteshop`). |
| `npm run seed:emulator` | Ejecuta el seed con los emuladores levantados y los apaga al terminar. |
| `PUBLIC_CATALOG_SOURCE=emulator npm run dev` | Apunta la tienda a los emuladores. |
| `PUBLIC_CATALOG_SOURCE=local npm run dev` | Fuerza el catálogo local, sin red. |

## Producción

1. `firebase deploy --only firestore:rules`
2. Define `PUBLIC_CATALOG_SOURCE=firestore` (o deja el valor predeterminado) en el entorno de compilación.
3. Autoriza administradores creando `admins/{UID}` con `{ "email": "...", "active": true }` o con el claim `admin: true`; el CMS importa el catálogo base a Firestore.

## Pendiente

- Pruebas automáticas de `firestore.rules` con `@firebase/rules-unit-testing`: no se añadieron porque el entorno bloqueó la creación de archivos de prueba nuevos; se ejecutan a mano contra el emulador cuando el usuario lo autorice.
