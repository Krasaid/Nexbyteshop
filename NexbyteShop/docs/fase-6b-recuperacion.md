# Respaldo y recuperación de NexbyteShop · Procedimiento para autorización posterior

**Estado**. Preparado para revisión. No se extrajeron pedidos, cuentas, registros de clientes ni credenciales. No se creó un respaldo de producción. Las pruebas disponibles son del emulador. Toda escritura remota, incluidas cargas de copias a almacenamiento remoto, requiere autorización expresa.

## 1. Preparar la ventana

- Confirmar por dos personas el origen `nexbyteshop-5e1a1`, base `(default)`, región `nam5` y sitio Hosting `nexbyteshop`. El sitio por defecto del proyecto tiene otro identificador.
- Registrar revisión Git aprobada, hashes del artefacto, ID de la versión de Hosting, reglas activas, índices y configuración del Worker. Guardar en un almacén privado la configuración que permita reconstruir el conjunto. El código local 6B difiere de la versión activa.
- Acordar hora de corte, responsable de recuperación, autorización, presupuesto de lecturas y criterio de reapertura. Pausar ventas, cambios del CMS, escrituras automáticas y cotizaciones. Verificar que los clientes antiguos no puedan seguir operando durante la ventana.
- Emplear una identidad temporal con permisos de lectura limitados. Excluir claves privadas del código, comandos, registros y evidencias. El [servicio gestionado de importación y exportación](https://firebase.google.com/docs/firestore/manage-data/export-import) requiere facturación. Este procedimiento evita activarlo. La recuperación puntual está deshabilitada en la base observada.

## 2. Capturar en modo de solo lectura

Preparar y revisar un lector independiente para producción antes de aplicarlo. Mantener intacto el bloqueo de `scripts/firestore-local.mjs`. No sustituir su host ni su proyecto. El siguiente es el contrato de captura, no una orden de ejecución.

1. Enumerar las colecciones raíz y las subcolecciones, incluidas las que puedan tener padres sin documento. Verificar como mínimo `categories`, `products`, `catalogs`, `sync`, `quotes`, `orders`, `movements`, `audit` y `admins`. Registrar expresamente las ausencias. Resolver cualquier ruta desconocida antes de aceptar la copia.
2. Fijar un instante UTC de lectura común y usar [documents.list de Firestore](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/list) con `readTime` constante, paginación completa y sin máscaras de campos. Recorrer todas las rutas. Si la ventana de lectura caduca, descartar la copia incompleta y empezar otra. Conservar ruta, tipos REST, datos y tiempos originales. No convertir enteros largos ni marcas de tiempo a números de precisión reducida.
3. Separar inventario, datos personales, permisos y auditoría en conjuntos cifrados en un volumen privado local. Crear un manifiesto por conjunto con origen, hora de corte, rutas, recuentos, longitud y SHA-256. Usar una clave de cifrado fuera del respaldo y proteger el manifiesto por separado. Mantener los originales sin cambios. Documentar responsable, acceso, retención y destrucción. No copiar estos archivos a Git ni a la carpeta pública.
4. Repetir control de recuentos y versiones, detectar documentos cambiados tras el corte y exigir que coincidan. Ante diferencias, investigar y repetir. Revisar [consumo disponible de Firestore](https://firebase.google.com/docs/firestore/quotas) antes de una segunda pasada. Registrar por separado referencias de imágenes y versiones de objetos. Firestore no contiene las imágenes de R2, los usuarios de Auth ni las reglas desplegadas.
5. Verificar una restauración aislada antes de la migración. La copia no se considera recuperable hasta superar esta prueba. No cargar datos de compradores en las pruebas habituales.

## 3. Restaurar y conciliar en aislamiento

- Verificar integridad, descifrado y autorización en un entorno restringido sin salida a servicios comerciales. Restaurar en un destino vacío. Revisar rutas, referencias de documento y tipos. Las referencias que cambien de proyecto requieren una conversión explícita y reversible. Conservar las marcas originales en el manifiesto porque el destino asigna tiempos nuevos.
- Comparar cada documento por ruta y campos tipados. Conciliar cantidades, mínimos, precios en centavos, categorías, activos, pedidos, suma de líneas, descuentos, devoluciones y últimos movimientos. No inferir descuentos en pedidos históricos. Validar por separado permisos y revocación.
- Repetir la migración con una copia anonimizada en el emulador. El [ensayo local](fase-6a.md) solo acepta nueve colecciones planas, IDs restringidos y lotes de hasta 500 escrituras u 8 MB. Un respaldo real más amplio requiere otro restaurador revisado. Detenerse ante un esquema no admitido.
- Registrar como criterios de aceptación cero diferencias sin explicar, cero referencias huérfanas, cero cantidades internas en la proyección pública y concordancia entre revisión privada, publicada y autorización de cotización.

## 4. Reversión controlada

Detener la apertura ante un precio distinto, una venta que no concilie, un error de permisos, un catálogo incompatible o la exposición de existencias. Conservar la pausa, el estado posterior y los registros de diagnóstico.

- **Sin escrituras posteriores**. Tras autorización específica, restaurar en mantenimiento los datos privados verificados, las reglas, el CMS y el artefacto compatibles. Usar precondiciones de versión. No reabrir el catálogo legado con stock o mínimos públicos. Si el conjunto anterior no permite un catálogo seguro, conservar la página de mantenimiento.
- **Con operaciones posteriores**. Prohibir la sustitución masiva desde la copia. Conciliar las operaciones nuevas por ID de pedido y movimiento, registrar diferencias y obtener aprobación de inventario antes de reaplicar cambios. No duplicar descuentos ni reposiciones.
- **Antes de reabrir**. Verificar lectura pública, acceso administrativo, ausencia de datos privados, producto agotado, pausa de cotizaciones y revisión del nuevo precio. Registrar quién aprobó la reapertura. La restauración local ensayada no constituye permiso para una restauración real.
