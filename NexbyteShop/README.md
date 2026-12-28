# NexbyteShop

Proyecto personal alojado en Firebase Hosting. La dirección definitiva de la [tienda](https://nexbyteshop.web.app/) y del [panel](https://nexbyteshop.web.app/admin/) usa el dominio incluido en Hosting.

Tienda de accesorios en español de El Salvador. Astro genera HTML estático y React activa la búsqueda, el carrusel, los favoritos y el carrito. El cliente revisa una cotización antes de enviar el mensaje por WhatsApp al **+503 7923 4059**.

La preparación vigente está en el [informe 6B.1](docs/6b1/informe.md), la [lista de archivos candidatos](docs/6b1/candidatos.txt) y el [plan de transición](docs/6b1/conciliacion.md). El lanzamiento sigue en espera.

Consulta el [informe técnico de la fase 1](docs/fase-1.md) para ver las pruebas y capturas.

## Desarrollo local

Usa Node.js 24.12 o posterior de la rama 24 y npm. Desde esta carpeta ejecuta los siguientes comandos.

```bash
npm ci
npm --prefix workers/r2-upload ci
npm run dev
```

Abre la URL de la terminal, normalmente <http://localhost:4321>. Astro copia los archivos de `public/` y genera la tienda completa en `dist/`. Edita los archivos fuente y vuelve a compilar para actualizar esa carpeta.

| Comando | Función |
| --- | --- |
| `npm run typecheck` | Comprueba Astro y TypeScript estricto. |
| `npm run build` | Genera la página estática y sus recursos. |
| `npm run verify` | Revisa el catálogo, el HTML compilado, los archivos y el destino de Hosting. Requiere una compilación actualizada. |
| `npm run check` | Comprueba tipos, dominio, catálogo, CMS, Worker y configuración. Compila y verifica la entrega. |
| `npm run test:r2-local` | Prueba el manifiesto y un bucket efímero en workerd sin conexiones a Cloudflare. |
| `npm run test:rules` | Prueba reglas y transacciones con Firestore emulado. |
| `npm run test:integration` | Usa Auth y Firestore locales y una compilación de prueba separada en `test-results/`. |
| `npm run preview` | Sirve la última compilación. |
| `npm run test:e2e` | Inicia una vista previa local en el puerto 4384 y prueba Chromium en escritorio y móvil. |

Antes de compilar, configura `PUBLIC_FIREBASE_API_KEY` en `.env` con la clave web del proyecto y usa `PUBLIC_CATALOG_SOURCE=firestore`. La validación comprueba el formato y la presencia de la clave en los archivos generados. La conexión con la cuenta real requiere una prueba aparte.

Las pruebas con emuladores requieren Firebase CLI y una versión de Java compatible. Ejecuta `npm run validate:release` para comprobar la compilación, las reglas, la recuperación, Chromium y la integración. `npm run preflight` comprueba además el destino, las variables y npm audit. Ninguno despliega. El comando `npm run deploy` requiere autorización de la fase 6C.

Para la primera ejecución de las pruebas instala Chromium con `npx playwright install chromium`. Después de cada cambio ejecuta `npm run check` y `npm run test:e2e`. Playwright intercepta las solicitudes externas. Las pruebas usan datos del catálogo de muestra y deben actualizarse si cambian los productos o precios.

## Organización

| Ruta | Contenido |
| --- | --- |
| `src/pages/index.astro`, `src/pages/admin.astro`, `src/layouts/` | Tienda pública (`/`), panel CMS (`/admin`), pie y metadatos |
| `src/components/` | Encabezado, carrusel, catálogo, detalle, carrito y pantallas del CMS en React |
| `src/styles/store.css`, `src/styles/admin.css` | Tailwind CSS 4 y estilos separados para tienda y CMS |
| `src/data/catalogo.ts`, `src/types/` | Datos y tipos del catálogo |
| `src/stores/shop.ts` | Zustand y persistencia local |
| `src/services/` | Firebase modular y eventos de Analytics |
| `src/utils/shop.ts` | Búsqueda, precios, enlaces y texto de la cotización |
| `public/` | Fotos WebP en `img/`, logotipo, fuente y licencia |
| `scripts/verificar.mjs`, `tests/` | Validación de la compilación y pruebas de navegador |

## Edición del catálogo

La tienda consulta `catalogs/storefront` al abrir y antes de cotizar. El CMS publica los productos activos con `available` booleano. El formato anterior con cantidades internas se rechaza. Confirma los datos comerciales antes de republicar. Los cambios de productos, categorías e inventario también pueden publicar automáticamente.

Usa IDs estables y precios en centavos de USD. `src/data/catalogo.ts` conserva el contacto y las muestras para pruebas. Para datos ficticios usa solo el emulador con proyecto demo. Consulta [el informe de estabilización](docs/estabilizacion-1.md).

## Firebase Hosting

El proyecto `nexbyteshop-5e1a1` conserva su sitio predeterminado. El destino local `tienda` apunta exclusivamente al sitio adicional `nexbyteshop` y usa `dist/`. La creación del sitio reservó `nexbyteshop.web.app`. La fase 1 no incluye publicación.

Para revisar la configuración con Firebase CLI y una sesión autorizada, ejecuta `firebase target` y `firebase hosting:sites:list --project nexbyteshop-5e1a1`. Después de compilar puedes ejecutar `npm run preview` para revisar `dist/` localmente.

## CMS administrativo (`/admin`)

El panel administrativo en `/admin` permite gestionar **productos**, **categorías**, **pedidos** y **stock**, protegido con Firebase Authentication y [firestore.rules](firestore.rules).

1. En Firebase Console habilita **Authentication → Sign-in method → Correo electrónico/contraseña** y crea tu usuario administrador.
2. Coordina el cambio de reglas con la migración del catálogo, el CMS y la tienda en la ventana autorizada de 6C.
3. Autoriza al usuario creando el documento `admins/{UID}` en Firestore con `{ "email": "tu@correo.com", "active": true }` (o asignando el custom claim `admin: true`). Al iniciar sesión sin permiso, la pantalla de `/admin` muestra el `UID` listo para copiar.
4. Revisa los datos en `/admin` y sincroniza el catálogo únicamente después de validar los productos y sus precios.
