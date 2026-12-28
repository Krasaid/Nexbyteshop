# Inventario, movimientos y transición de Firestore

**Plan para aprobación en 6C.** El ensayo local utilizó datos ficticios. No se leyeron pedidos ni movimientos reales en 6B.1. Las reglas de pausa son una propuesta independiente, fuera de firebase.json y de firebase.template.json.

## Antes de la ventana

1. Aprobar la identidad temporal de lectura, la custodia del respaldo, el acceso de recuperación, los responsables y la ventana. Registrar la versión activa de Hosting, reglas, índices, Worker y configuración privada. Identificar el candidato Git revisado. El primer commit local por sí solo no reconstruye producción.
2. Aplicar el [procedimiento de respaldo real](../fase-6b-recuperacion.md) cuando se autorice. Usar una captura consistente de Firestore, con paginación completa y el mismo instante de lectura. Conservar tipos, rutas, relaciones y un manifiesto de integridad en almacenamiento cifrado fuera de Git. Separar datos personales, autorizaciones y operaciones comerciales. Inventariar también Auth e imágenes. La copia de documentos no recupera estos servicios.
3. Verificar recuentos, hashes y restauración en destino aislado antes de migrar. Documentar el tiempo de recuperación y la pérdida máxima admisible. Reservar cuota para repetir la lectura al corte. Rechazar la entrega si la copia no se puede recuperar. No habilitar facturación ni apuntar scripts locales a producción.
4. Conciliar primero una copia anonimizada con IDs sustituidos de forma consistente. Registrar por separado los conflictos y su resolución. Al congelar las escrituras, comparar la captura inicial con la de corte y repetir los controles. No incluir nombres, teléfonos ni notas de clientes en la evidencia compartida.

## Hoja privada de conciliación

Una fila por operación y producto. Usar la [plantilla vacía](plantilla-conciliacion.csv) solo como referencia. Copiarla a un volumen privado antes de completarla. Agrupar líneas del mismo producto para contrastar cantidades. Para calcular importes sumar los precios históricos en centavos por sus cantidades, sin sustituirlos por precios actuales.

| Evento | Variación esperada por producto | stockDeducted después |
|---|---:|---|
| Alta pendiente | 0 | falso |
| Alta confirmada o confirmación pendiente | −cantidad, una sola vez | verdadero |
| Envío histórico o entrega tras descuento | 0 | verdadero |
| Cancelación sin descuento | 0 | falso |
| Cancelación tras descuento | +cantidad una vez | falso |
| Devolución con recepción física acreditada | +cantidad una vez | falso |
| Alta de inventario o ajuste | Diferencia autorizada entre después y antes | No corresponde |

- Inventariar pedidos, movimientos, productos y categorías. Exigir IDs válidos y referencias conocidas. Verificar el total en centavos, el estado, la transición desde el estado anterior, la existencia del movimiento y el indicador de descuento. Una operación repetida no implica una venta adicional.
- Por producto, partir de un saldo inicial documentado al corte anterior. Ordenar los movimientos por fecha del servidor. Resolver empates por la cadena de saldos y la operación vinculada. Si el orden no se puede demostrar, dejar la fila pendiente. Verificar que el saldo anterior enlaza con el siguiente y que ningún saldo sea negativo.
- Para cada operación exigir que después menos antes coincida con la variación esperada. No sumar el pedido y su movimiento por separado. Detectar descuentos duplicados, devoluciones sin recepción, movimientos huérfanos y ajustes sin justificación. Comprobar lastOperation cuando exista.
- Exigir que saldo inicial más variaciones coincida con stock privado y con el recuento físico. Una ausencia histórica de stockDeducted, movimientos o saldo inicial se resuelve con evidencia comercial. No inferirla automáticamente del estado.
- Comparar productos activos, categorías, destacados y precios con el catálogo comercial aprobado. Para cada producto activo, available debe coincidir con stock positivo. Comprobar que la proyección carece de stock, minStock, movimientos y datos personales. El comando local reconcile valida la proyección y los últimos movimientos referenciados. La reconstrucción histórica completa requiere la hoja y aprobación del responsable.

## Orden de transición para no exponer cantidades

**Nunca empezar la transformación de datos con la lectura pública antigua habilitada.** El documento actual ya expone cantidades. La pausa impide lecturas futuras una vez propagada. No recupera copias previamente descargadas.

1. Con autorización específica, detener operadores, automatizaciones y clientes con privilegios IAM. Preparar Hosting de mantenimiento sin catálogo, precios, cotizaciones ni datos de muestra. Verificar también cachés y sesiones abiertas.
2. Cerrar Firestore a clientes mediante el [conjunto temporal de pausa](firestore-pausa.rules) como sustitución completa. No añadirlo al conjunto anterior, porque una regla permisiva coincidente seguiría concediendo acceso. La pausa propuesta abarca toda la base. Confirmar dependencias compartidas antes de autorizarla. El cliente CMS también pierde acceso. Los [clientes de servidor con IAM](https://firebase.google.com/docs/firestore/security/get-started) requieren control separado.
3. Antes de tocar datos, comprobar desde un cliente nuevo, otro con sesión previa y un administrador que Firestore rechaza lecturas del catálogo anterior y escrituras del CMS. Esperar la propagación efectiva, incluidas escuchas abiertas. Si algún cliente conserva acceso al servidor, detener el proceso. No confiar solo en ocultar la interfaz.
4. Con la pausa verificada, terminar el respaldo de corte, restaurarlo en aislamiento y aprobar la conciliación. Para la operación real se requiere un procedimiento privilegiado aparte, con precondiciones y autorización explícita. Los adaptadores del repositorio están restringidos al emulador.
5. Preparar en privado la proyección nueva. Sustituir el documento completo, sin fusionar con campos antiguos. Publicar catálogo, metadatos de sincronización y autorización de cotización en una operación coherente. Mantener la pausa y validar el resultado guardado campo por campo, incluida la igualdad de las revisiones. No limitar la revisión a la interfaz.
6. Solo después de comprobar que no hay cantidades privadas en la ruta pública, activar las reglas definitivas con Hosting aún en mantenimiento. Verificar acceso anónimo al catálogo saneado, denegación de colecciones privadas y suspensión de cotizaciones pendientes. Las reglas definitivas comparan revisiones. La comprobación del contenido completo de la proyección sigue siendo imprescindible.
7. Tras aprobación separada, activar los artefactos compatibles de tienda y CMS en el target tienda. Validar recarga de clientes antiguos, cambio de precio, agotados y recuperación. Mantener cerrada la venta hasta la aceptación comercial.

**Reversión.** Ante cualquier discrepancia, cerrar de nuevo la lectura y las escrituras, preservar los cambios posteriores y detener cotizaciones. No reponer las reglas antiguas encima del catálogo con cantidades internas. Recuperar una combinación saneada y compatible o mantener el cierre. Si hay ventas posteriores, conciliarlas por operación antes de restaurar saldos. No ejecutar una sustitución masiva.
