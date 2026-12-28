# Fase 1 · Catálogo y publicación segura

**NexbyteShop · 27 de diciembre de 2026 · Node 24.22.1**

**Resultado local satisfactorio. Lanzamiento comercial pendiente.** El documento público existe y conserva el formato anterior. Desplegar solo la tienda nueva en este momento mostraría un error. La actualización del sitio y la publicación de datos aprobados deben coordinarse.

## Conexión y evidencia de producción

- Se contrastaron `.firebaserc`, `src/services/firebase.ts` y la petición del navegador. Coinciden en el proyecto `nexbyteshop-5e1a1`, base `(default)`, documento `catalogs/storefront`.
- La [lectura pública](https://firestore.googleapis.com/v1/projects/nexbyteshop-5e1a1/databases/(default)/documents/catalogs/storefront) pasó del 404 de la [auditoría previa](../informe.md) a HTTP 200. Firestore indicó una actualización el 27 de diciembre a las 17:26:43 UTC. Los 10 identificadores y precios coinciden con los de muestra. Se observaron campos `stock` y `minStock`. La coincidencia requiere revisión comercial y por sí sola no demuestra que los precios sean ficticios.
- La compilación local en Chromium consultó el mismo documento mediante `documents:batchGet`. El SDK recibió 200. Al inicio mostró «Cargando catálogo…». A los tres segundos aparecían el error y «Reintentar», con cero artículos y cero botones para agregar. La validación rechazó la estructura antigua.
- La revisión de producción se limitó a lectura pública. Sin acceso administrativo real, cambios de documentos, modificaciones de inventario, mensajes ni despliegues. La versión publicada conserva su comportamiento anterior y el documento actual sigue exponiendo cantidades.

## Cambios aplicados

| Área | Comportamiento verificable |
| --- | --- |
| Carga | El HTML inicial carece de artículos, precios, botones de cotización y precarga del destacado ficticio. `src/stores/shop.ts` inicia vacío. El carrito guardado se conserva durante la carga y ante errores. |
| Lectura | `src/services/catalog.ts` consulta el servidor con Firestore Lite y valida con Zod. Documento ausente, inválido, falta de conexión y espera superior a 10 segundos permiten reintentar. Una lista válida vacía tiene su propio aviso. Las respuestas tardías se descartan. |
| Cotización | `src/components/Panel.tsx` vuelve a leer el catálogo antes de generar el mensaje. Si cambia el nombre, precio o disponibilidad, actualiza el carrito y detiene la salida. Un artículo retirado se elimina del carrito al reconciliar con un catálogo no vacío. Un agotado bloquea la cotización hasta retirarlo. Cerrar el panel o cambiar cantidades invalida la operación en curso. |
| Publicación | `src/services/cms-logic.ts` proyecta solo productos activos con categoría válida. `available` es verdadero cuando hay existencias. La estructura estricta de `src/data/schema.ts` excluye cantidades internas. `src/services/publish.ts` reemplaza el documento público completo para retirar campos antiguos. |
| Demostración | Se eliminó la importación desde el panel y su servicio. Las muestras permanecen en las pruebas y en el script del emulador local. Se retiró la alternativa automática de la tienda. |

**Alcance de la disponibilidad.** La lectura confirma el precio y el indicador de disponibilidad publicados en ese instante. No verifica cuántas unidades quedan, reserva existencias ni detecta cambios privados pendientes de sincronización. El vendedor confirma cantidades y total por WhatsApp. El contacto general y la consulta de producto no generan cotizaciones con precios. R2 sigue utilizando la integración existente.

## Pruebas reproducibles

Ejecutadas desde `NexbyteShop/` con Node 24.22.1. **85 pruebas aprobadas** en la ejecución final de cada grupo.

| Comando | Evidencia |
| --- | --- |
| `npm run check` | 42 pruebas de Node aprobadas. Catálogo 13, CMS 5, Worker 19 y generación de configuración 5. Astro compiló ambas rutas y verificó el HTML y las cabeceras locales. |
| `npm run typecheck` | 51 archivos, 0 errores, 0 advertencias y una sugerencia previa por el parámetro sin uso en `tests/worker-delete.test.mjs:50`. |
| `node --test tests/domain.test.mjs` | 9 de 9. |
| `firebase emulators:exec --only firestore --project demo-nexbyteshop "node --test tests/rules.test.mjs"` | 6 de 6. La prueba usa la misma función de publicación del CMS. Verifica lectura pública, denegación de escritura sin rol, privacidad, producto inactivo, agotado, reemplazo de campos obsoletos, inventario privado intacto y catálogo vacío. |
| `npm run test:e2e -- --retries=0` | 28 de 28 en Chromium, 14 por perfil móvil y escritorio, 15.7 segundos. Firestore y WhatsApp interceptados. El CMS usa un backend simulado. |

En el primer recorrido ampliado la prueba de cuadrícula midió antes de que existiera el elemento. Se corrigió la espera en `tests/storefront.spec.ts` y se repitió la suite completa. Playwright ahora recoge solo los archivos de navegador para evitar ejecutar también las pruebas de Node durante el descubrimiento.

**Casos destacados.** Un cambio de $19.99 a $22.00 produjo cero solicitudes a WhatsApp al primer intento. El segundo generó una única solicitud interceptada con el total actualizado. Se comprobó bloqueo ante desconexión, agotamiento, datos internos, cambios de cantidad durante la lectura y documento ausente. Se simularon también carga lenta, vencimiento de 10 segundos, respuesta tardía y recuperación. El recorrido normal comprobó persistencia de dos productos, cantidades, favoritos y total de $34.99.

## Condiciones para una publicación posterior

1. Revisar en privado referencias, precios, imágenes, productos activos y disponibilidad con el responsable comercial. Respaldar los datos y verificar que las colecciones privadas están completas. El CMS puede publicar automáticamente al editar.
2. Ensayar en un entorno separado el cambio conjunto de tienda, CMS y documento. El cliente nuevo requiere `available` y rechaza los campos antiguos. Evitar que una sesión del CMS anterior vuelva a publicar el formato viejo. Preparar reversión compatible.
3. Con autorización de publicación, sincronizar exclusivamente datos aprobados desde el CMS actualizado. Comprobar que el documento público carece de `stock` y `minStock`, y que coincide con los datos aprobados. La proyección se aplica en el CMS. Las reglas actuales aún permiten a un administrador escribir otra estructura directamente.
4. Validar en móvil y escritorio una referencia disponible, una agotada y un cambio de precio. Autorizar promoción solo después de comprobar el catálogo real y el mensaje final.

La integridad de pedidos, la revocación de permisos, la validación operativa de R2 y la auditoría de dependencias continúan en las fases posteriores.
