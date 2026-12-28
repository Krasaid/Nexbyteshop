# Auditoría de seguridad — NexbyteShop

**Método:** revisión estática de `NexbyteShop/` + ejecución de `node scripts/verificar.mjs` (pasó, `exit=0`, 10 productos y 3 destacados). No ejecutado: `npm audit`, E2E, emulador ni consola de Firebase/Google Cloud. Al revisar el repo, el documento original parte de una premisa incorrecta: **sí existe panel admin** (`/admin`), el catálogo real vive en Firestore y hay un **Worker de Cloudflare R2**.

## Hallazgos

| ID | Severidad | Hallazgo | Evidencia |
| --- | --- | --- | --- |
| A-1 | Alto (estructural) | El pedido por WhatsApp se arma en el cliente y el comprador puede editar totales o productos antes de enviarlo | `src/utils/shop.ts:38,52-60`, `src/components/Panel.tsx:74-75` |
| M-1 | Medio | `firebase.json` solo define `Cache-Control`: sin `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS ni CSP | `firebase.json:10-20` |
| M-2 | Medio-bajo | `change()` acepta decimales/`Infinity` y `id` fuera del catálogo; `restore()` no cruza IDs contra el catálogo | `src/stores/shop.ts:37-59` |
| M-3 | Medio | `storageBucket` declarado sin `storage.rules` en el repo; restricciones de la API key no verificables desde el código | `src/services/firebase.ts:7-15`, `firebase.json` |
| M-4 | Medio | `nexbyteshop-5e1a1.firebaseapp.com` y posibles preview channels sin auditar | consola Firebase |
| M-5 | Medio-bajo | Sin MFA obligatorio ni protección de enumeración de correo verificable; la guarda del cliente es solo UX (las reglas sí protegen) | `src/services/auth.ts:22-30,37-50`, `firestore.rules:8-39` |
| M-6 | Medio-bajo | Worker R2 con CORS `*` por defecto, sin `nosniff` al servir y sin chequeo de frescura del token (`iat`/`auth_time`) | `workers/r2-upload/src/index.js`, `wrangler.jsonc` |
| B-1 | Bajo | `imageRefSchema` acepta cualquier URL `https://` y rutas `/img/` laxas; `resolveImage` devuelve cualquier `https://` tal cual | `src/data/schema.ts:12-21`, `src/utils/shop.ts:23-34` |
| B-2 | Bajo | SVG limpio y WebP sin EXIF/XMP; `pulse.webp` pesa 162,698 bytes y no hay tope de peso en `verificar.mjs` | inspección de `public/logo.svg` y chunks de `public/img/*.webp` |
| B-3 | Bajo | `trackSearch` envía el término crudo a Analytics (podría capturar un correo o teléfono escrito por el usuario) | `src/services/analytics.ts`, `src/components/Header.tsx:31` |
| B-4 | Bajo | Mensaje de WhatsApp sin tope de longitud; enlaces con `rel="noopener"` pero sin `noreferrer` | `Panel.tsx:42,74`, `index.astro:17,28`, `OrdersScreen.tsx:264` |
| B-5 | Bajo | `verificar.mjs` no comprueba cabeceras, SVG, archivos sensibles en `dist/` ni `rel`; faltan pruebas de reglas y de casos límite | `scripts/verificar.mjs`, `tests/storefront.spec.ts:84-97` |
| B-6 | Bajo (negocio) | Si Firestore falla o el catálogo es inválido, la tienda muestra el catálogo de muestra con `sample: true` | `src/stores/shop.ts:33`, `Storefront.tsx:26-27`, `catalogo.ts:6` |

## Detalle de lo importante

**A-1 WhatsApp.** Lo que está bien: el número sale del catálogo (`catalogo.ts:5`, validado en `verificar.mjs:33`), el mensaje usa `encodeURIComponent` y el texto ya dice "Total estimado" y pide confirmar precios. Lo que no se arregla en código: es una solicitud de cotización, no una orden. Control obligatorio: verificar productos y recalcular el total contra `catalogs/storefront` antes de cobrar o despachar. Si se automatiza pago/stock, validar todo en servidor.

**M-1 Cabeceras.** Añadir primero las cabeceras sin riesgo (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS) en `firebase.json`. Ojo: la CSP del documento original **rompería la tienda**: verifiqué que `dist/index.html` y `dist/admin/index.html` traen dos `<script>` en línea de Astro (`Astro.load` y helper de React), hay `style` en línea (`StoreLayout.astro:18`), y se habla con GTM/Analytics, `*.googleapis.com`, Firebase Installations, R2 y el Worker. Pasar primero en `Report-Only` con hashes de esos scripts y luego a bloqueo.

**M-2 Carrito.** Lo bueno: solo se guarda `{id, cantidad}`, cantidades enteras `1..99`, guarda contra claves de prototipo, `try/catch` en lectura/escritura y precios siempre desde catálogo (`cartLines` descarta IDs desconocidos). Huecos: `change()` no exige entero ni ID existente, y `restore()` deja IDs/favoritos desconocidos en `localStorage`. Fix: `Number.isSafeInteger(quantity)`, `id` en catálogo y limpieza al hidratar.

**M-3/M-4/M-5 Firebase y admin.** Reglas correctas: `admins/{uid}` solo lo lee su dueño, catálogo/productos/categorías/pedidos solo admin, lectura pública solo de `catalogs/storefront`. En consola: restringir API key por referrer (`nexbyteshop.web.app/*`, `nexbyteshop-5e1a1.firebaseapp.com/*` y dominio propio), confirmar Storage cerrado, activar Email Enumeration Protection y 2FA admin, revisar `hosting:channel:list` y borrar canales viejos. `.env` y credenciales no están rastreados en git.

**M-6 Worker R2.** Bien: token Firebase verificado (RS256, `aud`, `iss`, `exp`, `sub`), allowlist `ADMIN_UID`, 2 MB, WebP, clave `products/<slug>.webp`. Añadir `ALLOWED_ORIGIN` fijo, `X-Content-Type-Options: nosniff` en `GET`, comprobar `iat` reciente y, opcionalmente, dimensiones máximas.

**B-1 Imágenes.** Restringir `imageRefSchema` y `resolveImage` a: slug local, `^/img/[a-zA-Z0-9_-]+\.webp$`, `^r2:[a-z0-9_-]+/[a-zA-Z0-9_-]+\.webp$` y `https` solo a `pub-c517fc5f55eb4054aad141379087e6c8.r2.dev` y el host del Worker.

**B-6 Catálogo de muestra.** `unavailable` es un no-op en `Storefront.tsx:27`, así que si Firestore cae se siguen vendiendo/cotizando los 10 productos de ejemplo. Poner `sample: false` o mostrar un estado de error con reintento.

## Lo que ya está bien (verificado)

Cero `dangerouslySetInnerHTML`, `innerHTML`, `set:html`, `eval` o `javascript:`; sin lectura de parámetros de URL; `localStorage` blindado con `try/catch`; carrito sin precios persistidos; reglas de Firestore con mínimo privilegio; `/admin` con `noindex` y estados de sesión; `logo.svg` solo `<rect>`/`<path>`, sin scripts ni enlaces; WebP sin EXIF/XMP; `dist/` sin `.env`, `.map` ni credenciales; todos los `target="_blank"` con `rel="noopener"`; `verificar.mjs` ya valida unicidad de IDs y precios enteros vía Zod.

## Plan priorizado

1. **Ya, sin tocar código:** cabeceras Fase 1 en `firebase.json`, restricciones de API key, Storage cerrado, Email Enumeration Protection + 2FA admin, `ALLOWED_ORIGIN` y `nosniff` en el Worker.
2. **Antes de publicar:** CSP en `Report-Only` con hashes; decidir `sample: false`; recomprimir `pulse.webp`; correr `npm audit`.
3. **Código:** endurecer `change()`/`restore()`, allowlist de imágenes, sanear `trackSearch`, añadir `noreferrer`.
4. **Pruebas:** ampliar `verificar.mjs` (cabeceras, SVG, archivos sensibles, `rel`, peso de imágenes) y añadir a Playwright JSON corrupto literal, decimales, búsqueda con `<img onerror>` y comprobación del total en `[data-quote]`; usar `@firebase/rules-unit-testing` (ya está en devDependencies, sin uso) para probar las reglas.

## Preguntas abiertas y brechas

- **Dominio final:** ¿solo `nexbyteshop.web.app` o también `firebaseapp.com` y dominio propio? Asumido: incluir ambos de Firebase.
- **Storage:** sin `storage.rules` en el repo; asumido: deshabilitado.
- **Catálogo de muestra en producción:** ¿respaldo o estado de error? Asumido: estado de error.
- **MFA admin:** ¿basta 2FA en la cuenta Google/Firebase? Asumido: sí, y evaluar MFA de Firebase Auth si hay más administradores.
