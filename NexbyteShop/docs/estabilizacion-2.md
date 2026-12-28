# Fase 2 · Integridad de pedidos e inventario

**NexbyteShop · 27 de diciembre de 2026 · Validación local**

El CMS registra el pedido, el ajuste de existencias, el movimiento y la revisión pendiente en una misma transacción de Firestore cuando hay cambio de inventario. La publicación del catálogo se hace después. Si falla, el pedido queda guardado y el administrador puede reintentar solo la sincronización. El historial se conserva.

Se mantuvieron Astro, React, TypeScript, Firebase y R2. No se añadieron servicios de pago, tareas remotas ni funciones de servidor. No hubo accesos a datos reales para esta fase, migraciones ni despliegues de Hosting, reglas o Workers. La fase 3 queda pendiente.

## Estados y efectos

| Origen | Destino permitido | Efecto sobre las existencias |
| --- | --- | --- |
| Alta manual | Pendiente | Ninguno. Tampoco se reservan unidades. |
| Alta manual o pendiente | Confirmado | Descuento conjunto tras verificar productos activos, precio y cantidad disponible. |
| Pendiente | Cancelado | Ninguno para pedidos nuevos. Si un pedido antiguo ya descontó, se repone una vez. |
| Confirmado | Cancelado | Devuelve las unidades descontadas. |
| Confirmado | Entregado | Conserva el descuento. |
| Entregado | Devuelto | Requiere confirmar recepción física de todo el pedido en condiciones de reventa. Repone solo si hubo descuento. |
| Cancelado o devuelto | Ninguno | Estado terminal. No se reabre ni se elimina. |

Repetir el estado vigente no genera otra escritura. Se bloquean los demás cambios. El valor histórico `enviado` se conserva para leer pedidos antiguos y solo admite pasar a entregado. No se puede crear otro enviado. Se impide entregar un pedido sin descuento registrado. El motivo de la devolución física queda en el movimiento junto a `physicallyReceived`.

Una consulta de WhatsApp sigue siendo una cotización. El canal WhatsApp en el CMS identifica la procedencia. Solo la confirmación explícita de un administrador descuenta existencias. Un pedido entregado no se cancela. Las devoluciones parciales o de artículos dañados quedan fuera del flujo de reposición automática.

## Consistencia y recuperación

- **Transacciones.** Cada operación relee el pedido y los productos de Firestore. Agrupa las cantidades por identificador antes de escribir. Si una línea no tiene saldo o hay un error de validación, la operación completa se rechaza. El editor y la pantalla de stock conservan la versión que el operador comenzó a editar. Una edición obsoleta no puede revertir una venta.
- **Identidad.** El formulario genera un UUID y bloquea envíos simultáneos. Conserva la clave de un alta sin respuesta en la sesión de la pestaña, sin datos del cliente. El documento se denomina `ord_<UUID>`. Reutilizar la clave exige el mismo autor y los mismos datos de alta. Las transiciones usan pedido y destino, dado que no hay ciclos. Los ajustes usan producto y versión de origen. El código visible NB es una referencia comercial.
- **Bitácora.** `movements/{operación}` registra UID, hora del servidor, motivo, pedido, estados, recepción y un mapa de productos con cantidades anterior y nueva. En ajustes independientes el pedido es nulo. Los motivos son categorías de operación. Las reglas vinculan la escritura al movimiento, comprueban autor y tiempo, restringen transiciones y deniegan modificación y borrado de movimientos. Se conserva la colección previa `audit`. Se desactivan productos en vez de borrarlos para mantener la referencia de devoluciones.
- **Publicación.** Los cambios de catálogo incrementan `sync/catalog.revision` atómicamente. El publicador lee la revisión antes de consultar productos y categorías al servidor. Vuelve a compararla en la transacción que escribe `catalogs/storefront` y `sync/catalog.published`. Si una versión más reciente ganó, se rechaza el resultado obsoleto. Dos publicaciones de la misma revisión no duplican la escritura. La tienda acepta la revisión y valida la proyección sin saldos internos.
- **Recuperación.** Cuando el panel indica «Cambios guardados», usar **Reintentar publicación**. No crear otro pedido. La acción reconstruye el catálogo con la revisión vigente. Si la conexión se perdió durante el alta, reintentar en el formulario original. Si se cerró la pestaña o no hay almacenamiento disponible, comprobar el historial antes de iniciar un alta distinta.

## Pruebas y evidencias

Node 24.22.1. Comparación con la [línea base de la fase 1](estabilizacion-1.md). Los recuentos representan casos de prueba, incluidos los mismos recorridos de navegador en dos tamaños. Se adaptó la prueba de publicación anterior al contrato por revisión y el recorrido de ventas a la confirmación explícita.

| Grupo | Fase 1 | Fase 2 | Diferencia |
| --- | ---: | ---: | ---: |
| Catálogo, CMS, Worker y configuración | 42 | 42 | 0 |
| Dominio | 9 | 9 | 0 |
| Reglas y transacciones en Firestore Emulator | 6 | 25 | +19 |
| Chromium móvil y escritorio | 28 | 32 | +4 |
| **Total** | **85** | **108** | **+23** |

La compilación y la verificación de configuración pasaron. Astro informó 0 errores, 0 advertencias y una sugerencia previa por un parámetro sin uso en `tests/worker-delete.test.mjs`. [Extracto de las ejecuciones finales](estabilizacion-2-pruebas.txt).

| Escenario | Resultado comprobado |
| --- | --- |
| Dos cancelaciones simultáneas y una tercera repetida | Una reposición. Saldo final 1, dos movimientos contando el alta. |
| Dos pedidos por la última unidad | Una venta, otro pedido rechazado por insuficiencia, saldo 0 y un movimiento. |
| Doble envío y repetición desde otra sesión con la misma clave | Un pedido y un descuento. Se rechazó reutilizar la clave con otro estado inicial. |
| Desconexión tras guardar | Con la red del SDK desactivada falló la publicación. Tras reconectar se recuperó el mismo pedido y se publicó una vez sin repetir el descuento. |
| Publicación fallida por datos de categoría inválidos | El pedido sobrevivió. Tras corregir el dato de prueba, la publicación aislada cerró la revisión pendiente. |
| Pedido múltiple y líneas repetidas | Un faltante dejó cero pedidos y movimientos. Una orden válida descontó y repuso ambos productos. |
| Transiciones inválidas y devolución repetida | Bloqueados el salto de pendiente a entregado, la cancelación de entregado y la devolución sin confirmación. La segunda devolución no repuso de nuevo. |
| Inmutabilidad | Rechazados el actor falso, el borrado del pedido, el cambio directo de estado y la edición o eliminación del movimiento. |
| Concurrencia de publicación | Dos ventas de distintos administradores produjeron revisión 2. Se rechazaron la revisión antigua y la escritura pública sin cerrar la revisión. |
| Interfaz | Se probaron doble envío, reintento solo de publicación y aceptación o rechazo de la devolución física en ambos tamaños. Se mantuvieron los recorridos de tienda y carrito de fase 1. |

La primera prueba concurrente mostró que el emulador podía responder con denegación de permiso al evaluar una escritura que perdió la carrera. Se agregó un único segundo intento transaccional ante ese código. Se aplican las mismas reglas y se propaga un segundo rechazo. Las pruebas finales incluyen rechazos esperados que se verifican explícitamente.

Para reproducir desde `NexbyteShop/` con Node 24, las dependencias instaladas y Firebase CLI disponible, ejecutar por separado:

```sh
npm run check
node --test tests/domain.test.mjs
firebase emulators:exec --only firestore --project demo-nexbyteshop "node --test tests/rules.test.mjs"
npm run test:e2e
```

## Archivos modificados o creados

| Rutas | Intervención |
| --- | --- |
| `src/services/inventory.ts`, `src/services/transaction.ts` | Nuevos servicios para pedidos, inventario, movimientos y relectura concurrente. |
| `src/services/cms.ts`, `src/services/publish.ts`, `src/services/catalog.ts` | Integración con el CMS, revisión privada, sincronización y lectura pública. |
| `src/data/schema.ts`, `firestore.rules` | Estados, referencias de operación y reglas locales de integridad. |
| `src/components/admin/backend.ts`, `AdminApp.tsx`, `OrdersScreen.tsx`, `ProductsScreen.tsx`, `StockScreen.tsx` en el mismo directorio | Contratos, reintento, estados, confirmación física, desactivación y control de edición. |
| `tests/rules.test.mjs`, `tests/admin.spec.ts` | Emulador y pruebas de interfaz. |
| `docs/estabilizacion-2.md`, `docs/estabilizacion-2-pruebas.txt` | Informe y extracto de resultados. |

## Límites y pendientes antes de producción

1. La migración del catálogo anterior sigue pendiente. Coordinar más adelante el esquema público, el CMS, la tienda y las reglas. Una versión antigua del CMS no crea los movimientos requeridos. Conciliar pedidos históricos, productos faltantes y el indicador de descuento antes de operar sobre ellos.
2. Firestore Emulator comprobó reglas y concurrencia con datos ficticios. Chromium utilizó un backend simulado. No se comprobó una sesión real, tráfico sostenido, cuotas de Spark ni el tamaño máximo de un pedido. Cada publicación pendiente vuelve a leer los productos y categorías. No existe un proceso en segundo plano que publique con todos los paneles cerrados.
3. Una revisión pendiente puede dejar disponibilidad pública desactualizada hasta sincronizar. La verificación y el descuento del pedido se hacen contra el inventario privado. El indicador público no garantiza una cantidad.
4. La aplicación valida el detalle completo de las líneas. Las reglas comprueban los documentos escritos y su vínculo con el movimiento, sin recalcular todo el pedido ni reconstruir el catálogo desde las colecciones privadas. No se ha certificado resistencia a un administrador que construya operaciones arbitrarias. La revisión integral de permisos corresponde a la fase 3.
