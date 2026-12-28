# NexbyteShop · Fase 6A · 27 de diciembre de 2026

**Decisión comercial pendiente.** La preparación se ensayó con datos ficticios. La autorización de 6A termina antes de conectar Firebase o R2 reales. El estado de la tienda activa y el contenido de su base siguen sin verificar.

[Registro de pruebas](fase-6a-evidencia.txt) · [Lista de lanzamiento](fase-6a-checklist.md)

## Cotización y precios

El CMS actualiza el inventario y aumenta la revisión privada en la misma transacción. La publicación escribe juntos el catálogo, la revisión publicada, la entrada de auditoría y el documento `quotes/current`, que solo contiene `revision`. Las reglas permiten al comprador leer el último catálogo publicado y deniegan la consulta de `quotes/current` si falta la sincronización o difieren las revisiones. El comprador nunca necesita acceso a `sync/catalog`.

Al cotizar se vuelve a leer el catálogo desde el servidor y después se comprueba el permiso y el número de revisión. Ante un rechazo, cambio de revisión, dato ausente o fallo de red, el flujo se detiene antes de abrir WhatsApp. El botón para copiar un pedido extenso repite la comprobación. Si cambia un precio tras recuperar la conexión, se muestra el total actualizado y el comprador debe volver a cotizar.

**Criterio conservador.** Se pausan las cotizaciones ante cualquier revisión pendiente, incluso de categoría o stock. El comprador puede seguir navegando. Una consulta de disponibilidad sin precio sigue disponible. El control alcanza hasta la última lectura del servidor. Una cotización ya abierta, copiada o enviada y una pestaña con código anterior quedan fuera del control. El vendedor debe confirmar el precio final.

El cambio utiliza Firestore y reglas, sin funciones, tareas programadas ni servicios de pago de Firebase. La comprobación añade una lectura directa por intento y una escritura por publicación. Las consultas al catálogo y a la autorización también pueden consumir lecturas de `sync/catalog` al [evaluar las reglas de Firestore](https://firebase.google.com/docs/firestore/pricing). Medir el uso frente a las [cuotas de Spark](https://firebase.google.com/docs/firestore/quotas) antes de abrir.

## Dependencias

| Paquete | Antes | Ensayo 6A | Aviso anterior |
|---|---|---|---|
| Astro | 7.5.3 | 7.5.3 | Moderado indirecto |
| @astrojs/react | 7.1.11 | 7.1.11 | Moderado indirecto |
| SVGO | 4.1.0 | 4.1.0 | Moderado indirecto |
| css-select | 6.0.0 | 7.0.0 | Alto indirecto |
| css-what | 7.0.0 | 8.1.0 | Moderado |
| domutils | 3.2.2 | 4.1.2 | Alto |

El registro ofrecía bajar Astro a 5.15.9. Conservamos Astro y la integración. SVGO 4.1.0 declara css-select ^6 y css-what ^7. Se fijaron dos excepciones de versión en `overrides.svgo` tras un ensayo aislado. Superan los rangos declarados por SVGO y requieren revisión al actualizarlo. Se comprobó el árbol con npm, una instalación limpia desde el lockfile, optimización de un SVG con selectores, compilación y pruebas del proyecto. Retirar las excepciones cuando SVGO admita las versiones corregidas y repetir la verificación. El resultado de npm audit pasó de dos avisos altos y cuatro moderados a cero en el proyecto raíz. El Worker usa su propio manifiesto. [Detalle histórico de los avisos](excepciones-seguridad.md).

## Respaldo y recuperación en laboratorio

El comando `npm run test:recovery` ejecuta el ensayo de extremo a extremo en un emulador desechable. Para una sesión manual, iniciar `npm run emulator` y usar otra terminal en NexbyteShop con datos ficticios. El adaptador solo admite el proyecto y host indicados. Rechaza redirecciones y usa la API local del emulador. No se le pueden suministrar credenciales ni un destino remoto.

```bash
export GCLOUD_PROJECT=demo-nexbyteshop
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
mkdir -p backups
file=backups/antes.firestore-backup.json
npm run firestore:local -- backup --file "$file"
npm run firestore:local -- migrate --file "$file" --dry-run
npm run firestore:local -- migrate --file "$file" --apply
npm run firestore:local -- reconcile
```

1. Pausar escrituras. Dos recorridos paginados deben coincidir. Se respaldan los documentos de primer nivel de admins, categories, products, orders, movements, audit, catalogs, sync y quotes con sus tipos REST. El archivo se crea con permisos 0600, sin sobrescribir y con SHA-256 para comprobar integridad. El contenido está en claro. Mantenerlo fuera de Git y separado de registros públicos.
2. El alcance corresponde a las nueve colecciones conocidas. Subcolecciones, otras colecciones, Auth, reglas, índices, fotos y metadatos de creación del servidor quedan fuera. Si existen estructuras adicionales, detener la migración. Solo se admiten IDs alfanuméricos con guion o guion bajo. La comprobación de dos lecturas requiere una ventana sin escrituras.
3. Para probar la restauración, abrir un **emulador vacío** y ejecutar `npm run firestore:local -- restore --file "$file" --dry-run` y luego el mismo comando con `--apply` en lugar de `--dry-run`. Se comparan todos los campos restaurados. Los tiempos internos de escritura de Firestore cambian.
4. El modo predeterminado de restauración, migración y reversión es simulación. Cada aplicación vuelve a leer, usa precondiciones y compara el resultado. Se rechazan operaciones de más de 500 escrituras o 8 MB de JSON en un lote. El tamaño de catálogo se estima de forma conservadora con un tope de 900 000 bytes en el formato JSON tipado.

## Contrato de migración y reversión

La entrada admitida es un catálogo versión 1 con categorías, destacados y productos con precios enteros en centavos, stock y mínimo. Cuando faltan ambas colecciones privadas, se crean desde los datos completos del catálogo bajo el supuesto de que los productos públicos eran activos. La disponibilidad resulta de stock positivo. Cuando existe inventario privado se exige coincidencia de referencias, precios, cantidades y demás campos. Una mezcla parcial, pedidos con descuento desconocido, totales incoherentes, saldos distintos al último movimiento referenciado y productos huérfanos bloquean la operación. No se infiere el descuento histórico.

Se conservan pedidos y movimientos. El documento público nuevo excluye stock y mínimo. Una instalación 5.1 con revisión ya sincronizada solo necesita inicializar la autorización de cotización y comprobar la proyección. Las discrepancias requieren conciliación comercial y un respaldo nuevo.

**Reversión del ensayo**. Mantener la pausa y ejecutar `npm run firestore:local -- rollback --file "$file" --dry-run`. Ante cualquier diferencia posterior se rechaza la reversión. Cuando coincide, repetir con `--apply`. Se recupera el estado previo de los documentos. Las reglas nuevas bloquean el catálogo legado sin revisión. Nunca exponer un documento con existencias internas al restaurar reglas antiguas. Si hubo nuevas ventas, conservar el estado posterior y conciliar manualmente antes de cualquier reversión.

La migración real necesita un procedimiento autorizado aparte, un respaldo verificable del entorno real y una prueba de esquema con datos anonimizados. Estos comandos solo operan en el emulador.

## Verificación y versionado

`npm run preflight` valida Node 24, el destino local, la configuración web y de R2, npm audit, tipos, pruebas, compilación y los archivos generados antes y después de la integración. Termina sin desplegar. `npm run deploy` incorpora esa barrera y después publicaría Hosting y reglas con el proyecto explícito. No ejecutarlo en 6A. La prueba positiva se realizó en una copia aislada con valores sintéticos. Un formato de clave y una configuración local correctos no acreditan permisos ni conectividad.

El repositorio Git empieza una carpeta por encima de NexbyteShop. Se excluyeron el ZIP recibido, archivos de entorno, cachés, credenciales, material de claves, respaldos, archivos de compilación y registros. Se conservan las dos plantillas sin credenciales. Antes de versionar revisar desde la raíz `git status --short -uall`, los archivos incluidos y las capturas. La búsqueda de patrones comunes es orientativa. No se preparó el índice ni se crearon commits.
