# Informe técnico de la fase 1

NexbyteShop compila como sitio estático en `dist/`. Se creó el sitio adicional `nexbyteshop.web.app` y se verificó su asociación local con `tienda`. **No se realizó ningún despliegue.**

## Migración

- Astro 7.5.3 y TypeScript 5.9.3 en modo estricto sustituyen la compilación manual con esbuild. El HTML inicial contiene las diez tarjetas y el primer destacado antes de cargar JavaScript.
- React 19 activa la tienda mediante `client:load`. El layout y el pie se generan con Astro. Tailwind CSS 4 se integra mediante Vite y conserva los estilos y puntos de cambio existentes. Lucide sustituye los iconos de interfaz. Se mantiene el logotipo original de WhatsApp.
- Zustand 5 gestiona el carrito y los favoritos. Conserva las claves `nexbyte.cart` y `nexbyte.fav`, sus formatos y el límite de 99 unidades. Se descartan productos desconocidos y cantidades inválidas. Si el navegador bloquea el almacenamiento, los cambios duran hasta recargar la página.
- La configuración de Firebase 13.5.1 y los datos de contacto, categorías, productos y destacados coinciden con la copia previa. Se compararon byte a byte las diez fotos, el logotipo, la fuente y su licencia.
- La CLI confirmó que el proyecto `nexbyteshop-5e1a1` contiene los sitios `nexbyteshop-5e1a1` y `nexbyteshop`. El destino `tienda` apunta solo al segundo. La configuración del SDK conserva el proyecto original.

**Al cambiar de dominio**, el navegador mantiene el almacenamiento de cada origen por separado. Los datos guardados se recuperan al actualizar la tienda en el mismo origen. El nuevo dominio no hereda automáticamente los carritos de otro sitio.

## Comprobaciones locales

Se usaron Node.js 26.15.1, npm 11.21.3 y Playwright 1.66.0 con Chromium.

| Prueba | Resultado |
| --- | --- |
| `npm run check` | 19 archivos analizados, 0 errores, 0 advertencias. Una página estática generada. Verificación correcta de 10 productos, 3 destacados, recursos y destino. |
| `npm run test:e2e` | 12 de 12 casos aprobados. Seis escenarios en escritorio y en móvil emulado. |
| Navegación | Carrusel, detalle, cierre con Escape, búsqueda sin tildes, resultados vacíos, filtros y orden de precios correctos. |
| Compra | Persistencia tras recarga, cambios de cantidad, eliminación, favoritos, máximo de 99 y almacenamiento bloqueado. La cotización de una unidad Air Mini y dos cables USB-C sumó $34.99. Se verificó el texto completo sin enviar mensajes. |
| Diseño adaptable | Sin desbordamiento horizontal en 320, 375, 390, 580, 760, 768, 950, 1024, 1150 y 1440 px. Se verificaron las 2, 3 y 4 columnas según el ancho. |

### Comparación visual

Se capturó la página completa antes y después con Chromium, la fuente cargada y movimiento reducido. Las dimensiones y posiciones del encabezado, carrusel, imagen principal, títulos, cuadrícula, diez tarjetas y pie coincidieron en los cinco anchos. La sustitución de iconos por Lucide introduce diferencias visibles.

| Ancho en px | Píxeles RGB diferentes |
| ---: | ---: |
| 320 | 0,4145 % |
| 390 | 0,3424 % |
| 768 | 0,2342 % |
| 1024 | 0,2054 % |
| 1440 | 0,1262 % |

Capturas finales de [escritorio](capturas/escritorio.png) y [móvil](capturas/movil.png).

### Analytics y límites de la prueba

El SDK modular inicializó Analytics en Chromium. Las pruebas comprobaron los seis eventos en `dataLayer` y sus parámetros de búsqueda, moneda, valor y artículos según el evento.

- `search` al enviar una búsqueda.
- `view_item` al abrir el detalle.
- `add_to_wishlist` al guardar un favorito.
- `add_to_cart` al agregar productos.
- `remove_from_cart` al eliminar una línea.
- `begin_checkout` al elegir la cotización.

Playwright sustituyó las respuestas de configuración e instalación de Firebase y bloqueó el envío a servicios externos. Queda pendiente confirmar la recepción en Google Analytics con tráfico autorizado. La prueba móvil usó emulación en Chromium.

## Alcance pendiente

El catálogo sigue en modo de muestra. Firestore, Auth, el CMS y R2 quedan para fases posteriores. La URL pública de R2 facilitada para la fase 5 es `https://pub-c517fc5f55eb4054aad141379087e6c8.r2.dev`. Las imágenes siguen siendo locales.

## Reverificación y ajuste de alcance

Al revisar la entrega se encontró que `Storefront` intentaba leer el catálogo desde Firestore al cargar (resto de un intento previo de la fase 2). En un navegador sin acceso a Firestore eso producía una petición fallida, ocho segundos de espera y el aviso «No pudimos actualizar el catálogo» para cualquier visitante, además de contradecir el alcance de la fase 1.

- Se desacopló la tienda de esa conexión: usa únicamente el catálogo local y ya no realiza peticiones de red a Firestore. Se retiraron la sección `firestore`/`emulators` de `firebase.json` y las aserciones correspondientes en `scripts/verificar.mjs`.
- Se conservaron sin cambios `src/services/catalog.ts`, `firestore.rules`, `.env.example`, `src/data/schema.ts` y `tests/catalog.test.mjs`; el servicio de catálogo remoto queda inactivo hasta la fase 2 y el esquema sigue validando el catálogo local.
- Se actualizó `AGENTS.md` a la arquitectura Astro (antes describía la estructura antigua en `public/`) y el README para usar `npm run preview`.
- Se eliminaron de `package.json` los scripts `emulator`, `seed:emulator` y `test:firestore`, heredados del intento previo, que apuntaban a archivos inexistentes (`scripts/seed-emulator.mjs` y `scripts/test-firestore.mjs`). Se recrearán al iniciar la fase 2 si son necesarios.

Resultados de esta revisión (24 de diciembre de 2026):

| Prueba | Resultado |
| --- | --- |
| `npm run check` | Typecheck sin errores; 13 de 13 pruebas de catálogo; compilación estática de una página; verificación de 10 productos, 3 destacados y recursos correcta. |
| `npm run test:e2e` | 12 de 12 casos aprobados contra `dist/` en el puerto 4384. |
| Navegador (Chromium) | Escritorio 1280×900 y móvil 390×844: sin errores de página, sin desbordamiento horizontal, sin texto recortado ni solapado. La vista móvil muestra el menú compacto y la cuadrícula de dos columnas. |
| Red | Sin peticiones a Firestore. Solo fallan las peticiones externas a Firebase Analytics/GTM porque este entorno no tiene acceso a esos dominios; los eventos se verifican en `dataLayer` mediante las pruebas e2e. |
| Firebase Hosting | `firebase hosting:sites:list --project nexbyteshop-5e1a1` confirma los sitios `nexbyteshop-5e1a1` y `nexbyteshop`; el target `tienda` apunta a `nexbyteshop`. Sin despliegues. |
