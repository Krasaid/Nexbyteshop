# NexbyteShop · Checklist de lanzamiento

**Situación al cierre de 6A**. Lanzamiento en espera. Cada etapa posterior requiere autorización separada.

## 6A · Evidencia local

- [x] Revisión del árbol de npm, lockfile y excepciones de SVGO. Cero avisos en la última consulta.
- [x] Pruebas previas y nuevas, 138 de 138. Integración local adicional aprobada.
- [x] Pausa con precio distinto, navegación disponible y revisión del total tras sincronizar.
- [x] Respaldo, restauración en vacío, migración simulada, conciliación y reversión con datos ficticios.
- [x] Configuración de ejemplo, exclusiones Git y prueba negativa de configuración incompleta.
- [x] Comprobación local del destino `nexbyteshop-5e1a1` → `tienda` → `nexbyteshop`.
- [ ] Verificación independiente del código por el responsable del lanzamiento.

## 6B · Configuración real pendiente

| Variable o ajuste | Dónde suministrarlo | Criterio de aceptación |
|---|---|---|
| PUBLIC_FIREBASE_API_KEY | Entorno de compilación | Clave web del proyecto comprobada con una cuenta autorizada. El preflight solo comprueba formato y presencia en la compilación. |
| PUBLIC_CATALOG_SOURCE | Compilación | firestore, sin modo de ensayo ni hosts de emulador. |
| PUBLIC_R2_UPLOAD_URL | Compilación | Origen HTTPS del Worker, sin ruta. El CMS añade /upload. |
| PUBLIC_R2_BASE | Compilación | Opcional. Vacío conserva los slugs locales y lee las referencias r2 desde el Worker. Al configurarlo, comprobar también /img/ para las fotos antiguas. |
| NEXBYTE_WORKER_ORIGIN | Proceso de compilación y preflight | Lista separada por comas de los orígenes HTTPS aprobados de escritura y lectura para la CSP. También se admite la lista revisada de scripts/public-hosts.mjs. |
| FIREBASE_PROJECT_ID y BUCKET | wrangler.jsonc | Proyecto nexbyteshop-5e1a1 y binding BUCKET con bucket nexbyteshop. Confirmar el recurso de la cuenta real. |
| ALLOWED_ORIGINS | Worker y proceso de preflight | Incluir https://nexbyteshop.web.app y solo orígenes de tienda autorizados, sin ruta, comodines ni barra final. |
| ADMIN_UID | Secreto del Worker y entorno privado de preflight | UID autorizados separados por coma. Comprobar documento admins activo y revocación. Nunca usar prefijo PUBLIC_. |
| SUBIDAS_POR_HORA | Worker, opcional | Validar el límite operativo. El valor predeterminado es 60. |
| R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_URL_MODE | Solo CLI S3 si se autoriza | El flujo del Worker no requiere estas credenciales. No usarlas para el preflight. |

- [ ] Confirmar Auth, proyecto, reglas, permisos, cuenta desactivada y cuenta sin rol. Revisar dominios autorizados y restricciones de la clave.
- [ ] Verificar el Worker en un entorno separado. Ensayar CORS, subida WebP autenticada, lectura, rechazo a un usuario revocado y recuperación de una imagen antigua. El preflight verifica valores declarados localmente. No consulta el estado remoto.
- [ ] Validar la ruta de imágenes del Worker en workers.dev. [Cloudflare reserva r2.dev para desarrollo](https://developers.cloudflare.com/r2/buckets/public-buckets/). Revisar referencias absolutas heredadas y la CSP en modo informe.
- [ ] Repetir `npm run preflight` con configuración autorizada y conservar la evidencia sin credenciales. El comando `npm run r2:check` sí realiza operaciones remotas y queda fuera de 6A.

## 6C · Migración y despliegue pendientes

- [ ] Identificar la revisión Git aprobada. Revisar archivos, secretos y capturas antes de versionar. Validar hashes del artefacto y reglas que se usarán.
- [ ] Obtener el inventario de colecciones, subcolecciones y formatos reales. Acordar ventana de mantenimiento, responsables y pausa de escrituras y cotizaciones.
- [ ] Preparar bajo autorización el adaptador real de respaldo y migración compatible con Spark. Proteger los respaldos, probar su restauración aislada y documentar retención. Los scripts de 6A rechazan producción.
- [ ] Validar una copia anonimizada con el [procedimiento de ensayo](fase-6a.md). Conciliar IDs, cantidades, precios en centavos, pedidos históricos, movimientos y destacados. Resolver diferencias con el responsable comercial.
- [ ] Coordinar reglas, datos, CMS y tienda. Bloquear clientes antiguos durante el cambio. Confirmar que el catálogo público solo muestra disponibilidad y que las tres revisiones coinciden antes de reabrir.
- [ ] Ante diferencias o fallo de sincronización, conservar la pausa, guardar cambios posteriores y recuperar un conjunto compatible de reglas, datos y artefactos. Evitar restaurar stock o mínimos en una ruta pública.

## 6D · Apertura pendiente

- [ ] Revisar una referencia activa, una agotada, un cambio de precio pendiente, su recuperación, una cotización larga y la revisión del mensaje sin enviarlo.
- [ ] Medir lecturas, escrituras y tamaño del catálogo. Vigilar errores de permisos, sincronización, imágenes y el aviso de Vite sobre paquetes de más de 500 kB.
- [ ] Obtener conformidad comercial y autorización expresa antes de abrir.
