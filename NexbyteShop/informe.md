# NexbyteShop | Estado de producción, CMS y preparación para ventas

**27 de diciembre de 2026 · El Salvador** · [Tienda](https://nexbyteshop.web.app/) · [CMS](https://nexbyteshop.web.app/admin/)

## Decisión recomendada

**Pausar la promoción comercial y el despliegue de la versión local hasta publicar y validar el catálogo real.** La web abre y prepara consultas por WhatsApp con precios de muestra. El documento público que debería alimentar la tienda devuelve **404**. La compilación local, probada con la misma fuente, termina mostrando un error y cero productos.

Mientras se corrige, tratar cada mensaje como una consulta. Confirmar referencia, existencias, precio, envío y total antes de cobrar. El sitio puede servir para venta asistida una vez corregido el catálogo. Para aceptar compras autónomas aún faltan la creación confiable del pedido, la reserva de inventario y la confirmación de pago.

## 1. Qué vio un visitante en producción

| Comprobación | Resultado observado |
| --- | --- |
| Portada y administración | HTTP 200 por HTTPS en ambas. El CMS presentó correo, contraseña y botón de acceso. No se inició sesión. |
| Catálogo | El [documento público de Firestore](https://firestore.googleapis.com/v1/projects/nexbyteshop-5e1a1/databases/(default)/documents/catalogs/storefront) respondió 404 NOT_FOUND e identificó el documento ausente. Esto no determina si hay productos privados cargados en el CMS. |
| Móvil y escritorio | Chromium a 390 y 1440 px mostró 10 artículos, sin desplazamiento horizontal ni imágenes rotas entre las cargadas. En móvil, tras 12 segundos con red, el pie seguía indicando «Catálogo de muestra». Al simular la desconexión de Firestore en el navegador se mantuvieron artículos y cotización. |
| Carrito | En ambos tamaños, una unidad de Audífonos Air Mini generó un enlace a WhatsApp al +503 7923 4059 por **$19.99 estimados**. El texto pide confirmar precio y entrega. No se envió. |
| Seguridad HTTP | Ambas páginas entregaron HSTS y caché de una hora. En las respuestas examinadas faltaron CSP, CSP de reporte, X-Frame-Options, X-Content-Type-Options, Referrer-Policy y Permissions-Policy. |
| Versión | Hosting informó última modificación el 25 de diciembre a las 04:06 UTC. Identificadores publicados de Storefront y AdminApp `Dw9B_5Di` y `BRjTMCAM`. La compilación local generó `D-xkh1uD` y `VsZCxZ43`. No hay equivalencia verificable entre las dos versiones. |

**Riesgo del siguiente despliegue.** Con la compilación local configurada para Firestore y la lectura pública real, a los 250 ms había 10 botones de agregar habilitados mientras cargaba. Tras otros 12 segundos quedaban 0 artículos y aparecía «No pudimos cargar el catálogo». El estado inicial usa datos locales y la validación posterior los descarta. Ver `src/stores/shop.ts`, `src/services/catalog.ts` y `src/components/Storefront.tsx`. Ocultar precios y bloquear acciones hasta recibir datos válidos. Conservar el reintento ante fallos.

## 2. CMS y riesgos operativos

Los siguientes hallazgos proceden del **código local**. Falta comprobar el funcionamiento autenticado de la versión publicada. El panel implementa acceso con Firebase Auth, productos, categorías, destacados, publicación, imágenes, existencias y pedidos manuales. El comprador no crea un pedido confirmado desde el carrito.

| Prioridad | Evidencia y efecto | Corrección y prueba de cierre |
| --- | --- | --- |
| Alta | `src/services/cms.ts:295–344` decide si repone o descuenta usando el pedido recibido de la pantalla. La transacción relee productos, pero omite releer el pedido. Dos operadores podrían cancelar la misma orden y reponer dos veces. | Leer la orden vigente dentro de la transacción, validar el cambio y aplicarlo una sola vez. Con dos cancelaciones concurrentes de una unidad, el stock debe aumentar exactamente en una. |
| Alta | `cms.ts:239–293` guarda pedido y descuento juntos, luego publica el catálogo por separado. Si la publicación falla, el pedido ya existe. Repetir el alta genera otro identificador y puede duplicar el descuento. | Usar un identificador estable por operación, distinguir «guardado» de «pendiente de publicar» y reintentar solo la sincronización. Simular un corte entre ambas etapas. |
| Alta | `cms.ts:117–145` importa productos de muestra activos con 10 unidades y mínimo 3. Usa escrituras que reemplazan documentos del mismo ID. `AdminApp.tsx` ofrece importar cuando la lista está vacía, incluso antes de confirmar su carga. | Separar los datos de demostración de producción. Comprobar que finalizó la lectura, respaldar y evitar sobrescrituras. No usar la importación para resolver el 404 sin revisar inventario. |
| Alta | `OrdersScreen.tsx:149–155` pide confirmación y `cms.ts:346` borra el pedido sin conciliar stock. Existen reglas para bitácora, pero no se encontraron escrituras a ella desde `src/`. | Cancelar o archivar con motivo y responsable. Conservar historial y registrar el ajuste en la misma operación. Comprobar el caso de una venta ya entregada. |
| Media | `cms-logic.ts:29–41` incluye stock y mínimo interno en la proyección pública. El carrito limita a 99, sin cotejar disponibilidad. La escucha del catálogo se cierra tras la primera lectura válida. | Publicar solo disponibilidad comercial, actualizar al cotizar y volver a validar al confirmar. Probar producto agotado y cambio de precio con carrito abierto. |
| Media | En este entorno `PUBLIC_R2_UPLOAD_URL` y `PUBLIC_R2_BASE` están vacías. `src/services/r2.ts` rechaza la subida sin URL. La lectura tiene una ruta alternativa en `src/utils/shop.ts`. | Verificar configuración por entorno y probar una imagen WebP en pruebas. No se comprobó una avería de R2 en producción. |

La [documentación de transacciones de Firestore](https://firebase.google.com/docs/firestore/manage-data/transactions) explica los reintentos ante cambios en documentos leídos. Para proteger la transición de estado, la orden debe formar parte de esas lecturas.

## 3. Seguridad y deuda técnica

- **Acceso administrativo, prioridad alta de verificación.** Las reglas locales permiten lectura individual pública de `catalogs/storefront` y reservan pedidos, productos y categorías a administradores. Aceptan un rol en el token o un documento de administrador. El Worker usa otra lista de UID. Desactivar solo el documento puede dejar permisos por las demás vías. Comprobar reglas desplegadas, baja completa de un administrador, protección de cuentas, sesiones y segundo factor del CMS y de las consolas por separado. No hay evidencia en esta revisión de acceso indebido.
- **Datos y trazabilidad.** Los pedidos incluyen nombre, teléfono y notas. Las reglas locales permiten escritura administrativa sin validar la estructura de pedidos y productos. Restringir operaciones por función, validar campos y estados, registrar cambios y probar restauración de copias. No se verificaron copias, retención ni alertas. Revisar [lista de consola](docs/consola-checklist.md).
- **Protección del navegador.** La plantilla local añade cabeceras ausentes en producción. Priorizar protección frente a incrustación del CMS y validar ambas rutas después del despliegue. La [CSP de reporte](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy-Report-Only) solo informa. Revisar incidencias con Auth, Firestore, imágenes y Analytics antes de activar el bloqueo.
- **Dependencias.** `npm audit` informó 6 paquetes afectados, 2 de severidad alta, 4 moderada y 0 crítica. Las altas corresponden a domutils y css-select en la cadena de compilación de Astro/SVGO. El resultado no demuestra exposición del navegador. Revisar [excepciones](docs/excepciones-seguridad.md), actualizar en una rama de prueba y repetir auditoría y compilación antes de cambiar versiones mayores.
- **Versionado y entrega.** El repositorio raíz local carece de commits y la carpeta con código aparece sin seguimiento. No se pudo asociar el despliegue a una revisión. Confirmar el repositorio canónico, excluir secretos y artefactos, registrar versión, configuración y procedimiento de reversión. Alinear README y AGENTS con el CMS actual y Node 24 de `.nvmrc`.
- **Información comercial.** En la portada revisada no se identificaron enlaces claros a entregas, cambios, garantías o privacidad. Publicar condiciones, costos y plazos antes de solicitar datos. Separar en Analytics las consultas iniciadas de las ventas confirmadas.

## 4. Orden de trabajo y criterios para abrir ventas

1. **Hoy · responsable de catálogo.** Verificar proyecto y base de datos, revisar productos privados y respaldarlos. Publicar desde el CMS únicamente referencias y precios aprobados. Confirmar que el documento público responde 200, pasa el esquema y coincide con el inventario en al menos tres referencias, incluida una agotada.
2. **Antes del siguiente despliegue · desarrollo.** Eliminar la muestra durante la carga, probar catálogo válido, ausente, lento y sin conexión. Verificar que solo se pueda cotizar con datos confirmados. Preparar una versión recuperable y comprobar cabeceras y rutas en un entorno de prueba.
3. **Antes de operar pedidos reales · administración y desarrollo.** Verificar acceso y revocación, carga de imágenes, registro de cambios, respaldo y restauración. Probar alta repetida, cancelación simultánea y fallo de publicación. Conciliar pedidos contra inventario.
4. **Antes de automatizar cobros.** Calcular precios, descuentos y envío en servidor, reservar existencias con vencimiento, integrar una pasarela con confirmación verificable y procesar avisos repetidos una sola vez. Probar pago rechazado, cancelación, devolución y conciliación. Mantener WhatsApp como canal de consulta.

## 5. Pruebas y límites

| Verificación local | Resultado |
| --- | --- |
| `npm run check` | Correcto, incluidos tipos, catálogo, CMS, Worker, configuración, compilación y verificación. Dos sugerencias de variables sin uso. |
| `npm run test:e2e` | 16 de 16 en Chromium. Incluye carrito, persistencia, búsqueda y CMS. El CMS usa datos simulados y la tienda intercepta tráfico externo. No acredita publicación real. |
| `node --test tests/domain.test.mjs` | Correcto. |
| `tests/rules.test.mjs` con emulador Firestore y proyecto demo | 5 de 5. Cobertura centrada en auditoría y lectura pública. Ampliar a pedidos, productos, categorías y revocación. Incluir estas pruebas y dominio en el control automático. |

Se ejecutó con Node 26.15.1, fuera del rango declarado de Node 24. Repetir en el entorno previsto antes de liberar. La revisión de producción se limitó a navegación pública y lectura del catálogo. No incluyó consola privada, sesión administrativa, cambios de datos, pagos, envíos de mensajes, pruebas intrusivas ni despliegues. Es una observación puntual y no acredita disponibilidad continua.

[Auditoría local anterior conservada](docs/informe-anterior-2026-12-24.md)
