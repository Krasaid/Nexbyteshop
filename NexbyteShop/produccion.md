# NexbyteShop · Informe de preparación para producción

> Actualización del 27 de diciembre de 2026. La [fase 6A](docs/fase-6a.md) pasó 138 pruebas y la integración local. npm audit informó cero avisos en el lockfile actualizado. La [lista de lanzamiento](docs/fase-6a-checklist.md) recoge los bloqueos pendientes. El contenido siguiente corresponde a la fase anterior.

**27 de diciembre de 2026 · Fases 1 a 5.1 · Validación local con Node 24.22.1**

**Recomendación comercial: mantener el lanzamiento en espera.** La fase 5.1 pasó 129 pruebas locales y un recorrido adicional de integración. Falta coordinar los datos reales con las versiones nuevas de la tienda, el CMS y las reglas. Las subidas a Cloudflare R2 siguen pendientes de configuración y prueba remota.

No se desplegaron Hosting, Firestore Rules ni Workers. No se modificaron pedidos, productos ni existencias de producción. WhatsApp continúa como canal de venta asistida. La fase 6 no se ejecutó.

[Resultados de las pruebas](docs/produccion-pruebas.txt) · [Captura móvil](docs/capturas/fase5-390.png) · [Captura de escritorio](docs/capturas/fase5-1440.png)

## Fase 5.1 · Correcciones de la auditoría del 27 de diciembre

| Comprobación local | Resultado |
|---|---|
| `npm run check` | 58 pruebas aprobadas, tipos sin diagnósticos, compilación y verificación correctas |
| `npm run test:rules` | 33 pruebas aprobadas en Firestore emulado |
| `npm run test:e2e` | 38 pruebas aprobadas en Chromium móvil y escritorio sin reintentos |
| `npm run test:integration` | Auth y Firestore emulados, WebP, subida simulada, publicación pendiente y recuperación, revocación y lectura pública |

- **Precios y destacados.** Los títulos automáticos respetan el límite de 70 caracteres. Se comprobaron nombres de 70, 71 y 120 caracteres con cambios de precio y retirada del destacado.
- **Publicación.** El CMS indica la revisión pendiente. Usar «Reintentar publicación» evita repetir la operación de inventario. Mientras haya diferencias, el documento público conserva los últimos datos válidos. Pausar las cotizaciones si los precios están desactualizados.
- **Categorías.** El CMS archiva las categorías sin referencias y conserva su ID. Reasignar también los productos inactivos antes de archivar. La proyección rechaza referencias huérfanas. Coordinar el cambio de CMS y reglas porque se bloquea el borrado directo.
- **WhatsApp.** Las líneas incluyen referencia, cantidad e importe. Si el detalle compacto supera los 1,200 caracteres, la tienda permite copiarlo completo sin abrir el enlace.
- **Firebase.** La compilación rechazó una clave ausente, vacía, de espacios o de demostración. Queda pendiente validar la conexión real. La integración local usa una configuración separada.

Antes de la fase 6 siguen pendientes la revisión de los seis avisos de dependencias del informe, la prueba real de R2 y el ensayo de migración, conciliación y reversión del catálogo. Los resultados históricos de las fases previas se conservan a continuación.

## 1. Producción y alcance de la verificación

El proyecto configurado es `nexbyteshop-5e1a1`, con destino de Hosting `tienda`, [portada](https://nexbyteshop.web.app/) y [CMS](https://nexbyteshop.web.app/admin/). En la [auditoría inicial](informe.md) respondieron ambas páginas. El documento público faltaba y el visitante podía cotizar precios de muestra.

La última lectura pública de la fase 1 encontró `catalogs/storefront` con HTTP 200. Los diez identificadores y precios coincidían con la muestra y el documento aún incluía `stock` y `minStock`. Esa coincidencia requiere validación del negocio. Las fases posteriores se probaron en local. No se volvió a verificar el estado remoto ni se comprobó la consola privada.

**Riesgo del cambio de versión.** El cliente nuevo rechaza ese esquema antiguo y mostraría un error. Las reglas locales exigen movimientos y revisiones que el CMS anterior no genera. Actualizar solo una parte puede interrumpir las cotizaciones o las operaciones administrativas.

## 2. Cambios acumulados

### Fase 1 · Catálogo y cotización

- El HTML inicial no incluye productos de muestra, precios ni enlaces de cotización calculados. La importación de demostración se retiró del panel. Los datos ficticios se conservan para pruebas locales.
- Firestore Lite consulta el servidor. La tienda distingue carga, lista vacía y error, con reintento y límite de diez segundos. Ignora respuestas tardías y conserva el carrito durante una interrupción.
- La proyección pública solo contiene productos activos con categoría válida y un indicador `available`. Las cantidades y mínimos se quedan en los documentos privados.
- Antes de preparar WhatsApp se revisan precio, nombre y disponibilidad. Si cambiaron, se detiene la salida y se actualiza el carrito. El vendedor debe confirmar cantidad, importe y entrega. Ni consultar ni abrir WhatsApp reserva inventario.

[Informe y casos de la fase 1](docs/estabilizacion-1.md)

### Fase 2 · Pedidos e inventario

El pedido, sus movimientos, los cambios de stock y la revisión pendiente se guardan en una transacción cuando corresponde. Se releen los documentos antes de escribir. Un faltante revierte la operación completa. La clave estable del alta evita repetir descuentos por doble envío o por pérdida de la respuesta. Cuando el navegador lo permite, la clave se conserva en la pestaña sin guardar datos del comprador.

| Operación | Efecto comprobado en el flujo local |
| --- | --- |
| Alta pendiente | Sin reserva ni descuento. |
| Alta confirmada o confirmación de pendiente | Descuento una vez, con validación de precio y saldo. |
| Cancelación de pendiente o confirmado | Solo se repone si ya hubo descuento. |
| Entrega de confirmado | Conserva el descuento. Los pedidos antiguos «enviado» solo pueden avanzar a entregado. |
| Devolución de entregado | Requiere confirmación física de la devolución completa y apta para reventa. Repone una vez si se descontó. |
| Cancelado o devuelto | Estado terminal. Se conserva el historial. |

Se retiró el borrado físico de pedidos y se sustituyó el borrado de productos por desactivación. Los editores comprueban la versión leída para evitar que un ajuste antiguo deshaga una venta. El CMS separa el guardado de la publicación. Si aparece **Reintentar publicación**, usar esa acción para publicar la última revisión sin volver a crear el pedido. La comparación transaccional de `sync/catalog.revision` y `published` evita publicar datos antiguos.

[Informe de la fase 2](docs/estabilizacion-2.md) · [Pruebas de concurrencia y recuperación](docs/estabilizacion-2-pruebas.txt)

### Fase 3 · Seguridad, permisos y auditoría

- La sesión administrativa usa almacenamiento de sesión del navegador. El panel escucha los cambios de la cuenta, limpia datos privados al perder la sesión y unifica los mensajes de credenciales incorrectas, cuenta inexistente y cuenta deshabilitada.
- Si existe `admins/{uid}`, solo `active: true` permite el acceso. Una cuenta desactivada prevalece sobre un token que todavía incluya el rol. Si el documento no existe, se conserva la compatibilidad con el atributo administrativo del token. **Para revocar, marcar la cuenta inactiva y retirar el rol.** Borrar únicamente el documento podría reactivar el permiso del token.
- Las reglas comprueban campos, rangos, autor, tiempo de servidor, cambios de estado y vínculo con el movimiento. La lectura pública se limita al documento de tienda. El emulador rechazó la enumeración de colecciones privadas y la escritura de visitantes o usuarios sin rol.
- `movements` registra pedidos y ajustes con cantidades anteriores y nuevas. `audit` registra además altas o cambios y eliminaciones de categorías y publicaciones. Las dos bitácoras rechazan cambios y borrados. Repetir la misma revisión publicada no crea una segunda entrada.
- La configuración generada de Hosting incluye una política CSP de bloqueo para objetos, URL base, formularios y marcos. La política amplia de scripts, imágenes y conexiones sigue en modo de informe. La verificación local revisa las cabeceras y los hashes del HTML generado. No se comprobó su activación en Hosting.

**Dependencias.** La consulta de npm informa seis paquetes afectados, dos de gravedad alta y cuatro moderada. Las altas corresponden a `css-select` y `domutils` en la cadena de compilación. La corrección automática propuesta incluye bajar Astro de 7 a 5. Se mantuvieron las versiones y el archivo de bloqueo. Esto no certifica ausencia de riesgo en la compilación. Revisar [las excepciones documentadas](docs/excepciones-seguridad.md) cuando exista una actualización compatible.

### Fase 4 · Cloudflare R2

- El CMS exige un origen HTTPS válido, genera una clave distinta con UUID y conserva una referencia portátil `r2:products/…`. Convierte imágenes a WebP, limita el lado mayor a 1600 píxeles y el archivo resultante a 2 MiB. Muestra progreso, impide guardar durante la subida y corta la espera tras 30 segundos. Una respuesta con una ruta distinta de la esperada se rechaza.
- El Worker mantiene la verificación del token de Firebase, la lista de UID y los orígenes CORS. También consulta el permiso vigente en Firestore con el token del usuario antes de escribir o borrar. Si no se puede verificar el permiso, la operación se detiene.
- La escritura condicional evita reemplazar una imagen existente. Se comprobaron WebP válido e inválido, respuesta 409 ante colisión, lectura por ETag con 304, error del depósito, revocación y rechazo de acceso sin permiso. El CMS no llama al borrado de imágenes.
- `PUBLIC_R2_UPLOAD_URL` y `PUBLIC_R2_BASE` están vacías en el entorno revisado. La subida queda deshabilitada y se pueden elegir imágenes existentes. El verificador comprueba los orígenes configurados frente a la lista aprobada para CSP.

**Límite de la validación.** El Worker se ejecutó con un depósito en memoria y autorización simulada. Chromium convirtió una imagen real y recibió una respuesta de subida simulada. Queda por probar un Worker y un bucket reales autorizados, incluidos CORS, la lectura del permiso y la distribución de imágenes. No se subieron ni borraron objetos remotos.

### Fase 5 · Rendimiento, SEO y experiencia de uso

- Se separaron Auth y Firestore administrativo del código público. Analytics se carga desde la portada y queda fuera del CMS y del modo emulador. La búsqueda sin texto evita normalizar cada ficha.
- Se configuró como URL canónica el dominio de Hosting actual. Se añadieron título y descripción para El Salvador, Open Graph, datos estructurados de sitio web, `robots.txt` y `sitemap.xml`. El mapa contiene únicamente la portada. El CMS mantiene `noindex, nofollow`. El marcado no inventa precios, ofertas ni páginas individuales.
- Se conservaron la identidad visual, las categorías, los favoritos y el carrito. Hay un enlace de teclado para saltar al contenido, un encabezado principal estable, controles táctiles ampliados y un total anunciado al cambiar cantidades. Un único destacado oculta la navegación del carrusel. Una foto que falla muestra un aviso. El producto agotado se puede consultar sin añadirlo.
- Se centralizó la conversión de centavos a dólares y se eliminaron funciones y listas sin uso. El cálculo de una unidad de $19.99 más dos de $7.50 da $34.99. Se comprobó mediante pruebas.

| JavaScript de portada | Bytes sin comprimir |
| --- | ---: |
| Compilación local anterior a la fase 3 | 1.011.006 |
| Compilación local de la fase 5 | 463.108 |
| Diferencia | **547.898 bytes menos, un 54,19 %** |

Medición en Chromium con un contexto nuevo y solicitudes externas bloqueadas hasta mostrar el estado de error. Se sumaron los tamaños en disco de los archivos JavaScript locales solicitados una vez por URL. Reducción porcentual = (bytes anteriores − bytes actuales) / bytes anteriores × 100. No se midieron tiempos de producción, transferencia comprimida, posicionamiento ni Core Web Vitals.

## 3. Resultados finales y comparación

| Grupo | Fase 1 | Fase 2 | Fase 5 |
| --- | ---: | ---: | ---: |
| Catálogo, CMS, Worker y configuración | 42 | 42 | 46 |
| Dominio | 9 | 9 | 11 |
| Firestore Emulator | 6 | 25 | 29 |
| Playwright móvil y escritorio | 28 | 32 | 36 |
| **Pruebas aprobadas** | **85** | **108** | **122** |

**Cero fallos en las suites finales.** La comprobación final de Astro y TypeScript revisó 58 archivos fuente con cero errores, advertencias o sugerencias. Se excluyeron los artefactos compilados del recorrido de integración. Se probaron anchos de 320 a 1440 píxeles en Chromium. Las capturas adjuntas utilizan datos ficticios.

**Integración adicional aprobada**, fuera del recuento de 122. Con Auth y Firestore Emulator se inició sesión, se procesó un WebP con una subida simulada, se publicó el catálogo de prueba y se desactivó al administrador con el panel abierto. El panel retiró el acceso y la tienda pública leyó los diez productos de prueba. La primera ejecución con HTML interceptado falló al conectar con Auth. Se corrigió el entorno utilizando el servidor de vista previa de Astro en la interfaz local.

Comandos ejecutados desde `NexbyteShop/` con Node 24.22.1 y las dependencias instaladas.

```sh
npm run check
node --test tests/domain.test.mjs
firebase emulators:exec --only firestore --project demo-nexbyteshop "node --test tests/rules.test.mjs"
npm run test:e2e
npm run test:integration
npm run typecheck
npm audit --json
```

La auditoría de npm se cuenta aparte y mantiene los seis avisos. Los recorridos de Playwright interceptan solicitudes externas. La integración usa datos del proyecto demo y una compilación separada bajo `test-results/`.

## 4. Mapa de los cambios

| Área | Archivos principales, relativos a NexbyteShop |
| --- | --- |
| Esquema y lógica compartida | `src/data/catalogo.ts`, `src/data/schema.ts`, `src/utils/shop.ts`, `src/stores/shop.ts` |
| Tienda | `src/components/Storefront.tsx`, `Header.tsx`, `Hero.tsx`, `Catalog.tsx`, `Panel.tsx`, `ProductImage.tsx` y `src/styles/store.css` |
| SEO y páginas | `astro.config.mjs`, `src/layouts/StoreLayout.astro`, `src/pages/index.astro`, `robots.txt.ts`, `sitemap.xml.ts` |
| Servicios en src/services | `firebase.ts`, `adminFirebase.ts`, `auth.ts`, `analytics.ts`, `catalog.ts`, `cms.ts`, `cms-logic.ts`, `inventory.ts`, `transaction.ts`, `publish.ts`, `r2.ts` |
| Panel en src/components/admin | `AdminApp.tsx`, `backend.ts`, `OrdersScreen.tsx`, `StockScreen.tsx`, `ProductsScreen.tsx`, `ImageField.tsx` |
| Permisos y publicación | `firestore.rules`, `firebase.template.json`, `scripts/build-firebase-config.mjs`, `scripts/public-hosts.mjs`, `scripts/verificar.mjs`, `workers/r2-upload/src/index.js` |
| Entorno y pruebas | `package.json`, `tsconfig.json`, `playwright.config.ts`, `.env.example`, `scripts/seed-emulator.mjs`, `tests/cms-emulator.mjs`, `tests/helpers/catalog.ts`, `tests/admin.spec.ts`, `tests/storefront.spec.ts`, `tests/rules.test.mjs`, `tests/worker-delete.test.mjs`, `tests/domain.test.mjs`, `tests/build-config.test.mjs` |
| Documentación y evidencias | `README.md`, `informe.md`, `docs/estabilizacion-1.md`, `docs/estabilizacion-2.md`, `docs/estabilizacion-2-pruebas.txt`, `docs/produccion-pruebas.txt`, capturas en `docs/capturas/` y este informe |

El repositorio raíz local no tiene commits. La comparación es funcional y se apoya en las ejecuciones registradas y los informes previos. No se identificó una revisión Git que garantice equivalencia con la web desplegada.

## 5. Condiciones para decidir el lanzamiento

- [ ] Confirmar el repositorio de entrega, guardar una revisión identificable sin secretos, respaldar Firestore y probar restauración y reversión.
- [ ] Verificar productos privados, precios, fotografías, categorías, pedidos históricos y saldos. Revisar especialmente descuentos antiguos, pedidos en tránsito y devoluciones. No importar muestras para completar datos faltantes.
- [ ] Comprobar permisos y baja de cuentas en las consolas reales, autenticación reforzada, restricciones de claves y registro de incidencias. Los administradores conservan permisos amplios. Las reglas no reconstruyen cada línea de una orden ni recalculan la proyección completa.
- [ ] Configurar y probar R2 en un entorno autorizado. Usar orígenes HTTPS sin ruta, incluirlos en la lista de CSP, verificar `ADMIN_UID` y `ALLOWED_ORIGINS` y confirmar que un usuario revocado no puede escribir. Revisar la [guía R2](docs/r2.md).
- [ ] Ensayar en un entorno separado el cambio coordinado de reglas, CMS, Worker, catálogo y tienda. Verificar un producto agotado, cambios de precio, cantidades, navegación móvil, reintento de publicación y cada cabecera HTTP.
- [ ] Revisar las dependencias pendientes, el consumo de lecturas de Spark, la disponibilidad real y las condiciones comerciales de entrega, cambios, garantía y privacidad. Confirmar la aprobación antes de cualquier despliegue.

**Escalado.** Si el volumen vuelve costosa la lectura completa del catálogo o se necesita recuperar publicaciones sin el panel abierto, trasladar la sincronización a una tarea de servidor que procese solo las revisiones pendientes.
