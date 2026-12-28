# NexbyteShop · Fase 6B · Infraestructura

**27 de diciembre de 2026 · El Salvador · Mantener el lanzamiento en espera.**

Las consultas reales fueron de lectura. Se comprobaron Firebase y la estructura del inventario. No se probó un inicio de sesión de cliente o de administrador. No hubo conexión al bucket real, publicación de servicios, cambios en documentos, migración, commit ni push.

[Evidencias y hashes](fase-6b-evidencia.txt) · [Procedimiento de recuperación](fase-6b-recuperacion.md) · [Variables y checklist de 6A](fase-6a-checklist.md)

## 1. Estado observado en Firebase

| Comprobación | Resultado de lectura |
|---|---|
| Proyecto | nexbyteshop-5e1a1 activo. La app web, el identificador del proyecto y la clave web local coinciden con la configuración de Firebase. |
| Hosting | [nexbyteshop.web.app](https://nexbyteshop.web.app/) figura como USER_SITE. El sitio por defecto del proyecto es otro. Conservar el destino explícito tienda → nexbyteshop. |
| Páginas | Portada y [/admin/](https://nexbyteshop.web.app/admin/) devolvieron HTTP 200. Panel con noindex, HSTS presente. No se observó la cabecera Content-Security-Policy aplicada en estas respuestas. |
| Authentication | Correo y contraseña habilitados, acceso anónimo deshabilitado. El dominio nexbyteshop.web.app y su alias nexbyteshop.firebaseapp.com faltan en authorizedDomains. Los dominios del proyecto con sufijo -5e1a1 sí figuran. |
| Firestore | Base (default), modo nativo, edición Standard, ubicación nam5. Recuperación puntual desactivada. La edición de la base no acredita el plan de facturación. |
| Reglas | La versión activa difiere de la local y carece del control quotes/current. Las consultas autenticadas a sync/catalog y quotes/current devolvieron 404. |

La lista de dominios importa para [flujos de autenticación con redirección](https://firebase.google.com/docs/auth/web/redirect-best-practices). El CMS actual usa correo y contraseña. La ausencia del dominio requiere revisión y una prueba autorizada del flujo utilizado. Por sí sola no demuestra que falle el inicio de sesión directo.

### Catálogo actual

La lectura pública de catalogs/storefront devolvió versión 1 sin revisión, con 5 categorías, 3 destacados y 10 productos únicos. Los diez precios en centavos y sus IDs coinciden con la muestra local. Las diez referencias de imagen son locales. **Los diez productos exponen stock y minStock. Ninguno tiene available.** La nueva tienda rechaza este esquema. El bloqueo de cotizaciones pendientes sigue sin estar activo en producción.

La consulta privada encontró 5 categorías y 10 productos. La validación de los campos del catálogo y el inventario en memoria produjo 10 productos y 5 categorías en el esquema nuevo. La revisión 0 es el resultado calculado del ensayo. No se escribió en Firebase. Quedan fuera de esta comprobación pedidos, movimientos, ventas, permisos individuales y conformidad comercial. No se guardó el contenido del inventario en las evidencias.

## 2. Worker y Cloudflare R2

La configuración local identifica el Worker nexbyteshop-r2-upload, con fecha de compatibilidad 2026-12-01, proyecto correcto y binding BUCKET para nexbyteshop. No se consultó la cuenta de Cloudflare. Se preparó un [entorno R2 local con Miniflare](https://developers.cloudflare.com/workers/testing/miniflare/storage/r2/) y workerd, almacenamiento efímero, un UID sintético y solicitudes salientes interceptadas. El ensayo no utiliza credenciales de Cloudflare.

**Fallo reproducido y corregido localmente.** La validación del administrador utiliza redirect con valor error. El runtime de Workers rechazó la opción y la subida devolvió 503 antes de confirmar el permiso. Se añadió fetch_redirect_error a compatibility_flags en wrangler.jsonc. Una prueba verifica que el manifiesto conserva la opción y otra verifica el comportamiento en el runtime. La corrección queda pendiente de publicación autorizada.

| Ensayo aislado | Resultado |
|---|---|
| Preflight CORS, origen permitido y otro origen | 204 y 403 |
| Eliminación sin sesión | 401 |
| Carga WebP de prueba y segundo intento sobre la misma clave | 201 y 409 |
| Lectura | 200, image/webp y coincidencia byte a byte |
| Redirección en la consulta de permisos y administrador revocado | 503 y 403, objeto conservado |
| Eliminación autorizada y lectura posterior | 204 y 404 |

El Worker de producción no tiene paquetes de ejecución externos declarados. Miniflare 5.20261217.1 y workerd 1.20261217.1 pertenecen al entorno de desarrollo. Se incorporó un lockfile independiente. La CLI Wrangler no está instalada ni forma parte de esta auditoría. La prueba local se reproduce con los comandos siguientes desde NexbyteShop.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm --prefix workers/r2-upload ci --ignore-scripts --no-audit --no-fund
npm audit
npm --prefix workers/r2-upload audit
npm run test:r2-local
npm run preflight
```

## 3. Validación y dependencias

Ambas instalaciones fueron limpias, desde los lockfiles y con caché local. Las dos auditorías consultaron el registro npm y reportaron cero vulnerabilidades. El árbol conserva Astro 7.5.3 y @astrojs/react 7.1.11. Las excepciones de SVGO 4.1.0 fijan css-select 7.0.0 y css-what 8.1.0, con domutils 4.1.2. Se verificaron el árbol, la optimización de un SVG con estilos y la compilación. Mantener la [justificación de los overrides](fase-6a.md) hasta que SVGO admita las versiones y se repitan las pruebas.

| Grupo | Aprobadas |
|---|---:|
| Dominio | 11 |
| Catálogo | 13 |
| CMS | 5 |
| Worker en Node | 22 |
| Configuración | 9 |
| Manifiesto y workerd con R2 local | 2 |
| Reglas y transacciones Firestore | 35 |
| Recuperación | 3 |
| Navegador móvil y escritorio | 40 |
| **Total** | **140/140** |

Son 11 más que las 129 de 5.1 y 2 más que las 138 de 6A. Además pasó la integración con Auth y Firestore emulados, bloqueo de cotización pendiente y revisión del nuevo total. Tipos sin diagnósticos. Persiste el aviso de Vite sobre paquetes de más de 500 kB.

**Preflight con la configuración actual, código 1.** Faltan PUBLIC_R2_UPLOAD_URL, ALLOWED_ORIGINS y ADMIN_UID en los valores disponibles para la comprobación. La lista local de orígenes aprobados está vacía. La ausencia local no acredita los valores del Worker remoto.

**Preflight en copia aislada, código 0.** Se usaron valores sintéticos y respuestas de prueba. La comprobación incluye ahora las dos auditorías, ambos entornos de Worker y la suite completa. Los archivos compilados con valores sintéticos se excluyen de cualquier entrega.

## 4. Lista de cierre pendiente

- [ ] Revisar los dominios de Auth. Autorizar solo los necesarios y validar el acceso con una cuenta de prueba. Confirmar permisos del documento admins y revocación sin modificar operadores reales.
- [ ] Verificar en Cloudflare la cuenta, límites del plan, Worker, binding y credenciales disponibles. Mantener Firebase Spark y Cloudflare Free. No se cambió ningún plan.
- [ ] Aprobar por separado la creación o uso de un Worker y bucket de pruebas independientes. Antes de cada escritura remota, confirmar alcance, recurso y autorización. No reutilizar el bucket comercial.
- [ ] Definir PUBLIC_R2_UPLOAD_URL como origen HTTPS sin /upload y aprobarlo mediante NEXBYTE_WORKER_ORIGIN en el proceso de compilación. Mantener PUBLIC_R2_BASE vacío para conservar los slugs locales hasta validar el inventario de imágenes. Si se habilita, aprobar también su origen y verificar /img/ y /products/.
- [ ] Proporcionar ALLOWED_ORIGINS con los orígenes comerciales exactos y ADMIN_UID desde un gestor privado, tanto al Worker como a la comprobación local. No usar credenciales S3 del bucket comercial. Repetir el ensayo remoto con una clave única de prueba solo tras autorización.
- [ ] Ejecutar preflight con la configuración definitiva. Validar el artefacto, la CSP y el destino tienda. No utilizar el sitio por defecto ni publicar la tienda nueva sobre el catálogo actual.
- [ ] Antes de 6C, aprobar el [respaldo y restauración](fase-6b-recuperacion.md), verificar pedidos y movimientos históricos y probar reversión. Coordinar una ventana de mantenimiento que cierre el acceso a cantidades privadas y evite cotizaciones de clientes antiguos.
- [ ] Revisar de forma independiente los cambios y autorizar el punto de restauración Git antes de cualquier despliegue.

## 5. Versionado propuesto

La raíz Git contiene el directorio NexbyteShop y su .gitignore exterior. Rama master sin commits ni archivos en el índice. No hay un punto Git previo recuperable. Las exclusiones cubren entornos, estados de Wrangler, claves, respaldos, archivos HAR, volcados, dependencias, compilaciones y el ZIP original. La búsqueda de patrones comunes y coincidencias con la configuración local no encontró credenciales reales entre los candidatos. Las URL con credenciales ficticias de dos pruebas ejercitan el rechazo de orígenes inválidos. Revisar también las capturas antes de aprobar el primer commit.

**Asunto propuesto** — `Prepara NexbyteShop 6B y valida Firebase y R2 localmente`.

Al autorizarlo, revisar el primer conjunto completo de archivos desde la raíz, mantener los dos lockfiles y las plantillas vacías, comprobar el índice y registrar el SHA del commit revisado. Propuesta de etiqueta local posterior a la aprobación — `nexbyteshop-6b-pre-6c`. Ese punto identifica el código candidato. La restauración de la versión activa requiere también su propio artefacto, reglas y respaldo de datos.
