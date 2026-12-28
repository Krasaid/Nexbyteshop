# Fase 6B.1 · Configuración y primer commit

**27 de diciembre de 2026 · El Salvador. Mantener la producción en espera.** El acceso pendiente a Cloudflare impide completar la comprobación de la infraestructura. El documento público sigue exponiendo cantidades. Ninguna de las medidas preparadas se ha aplicado remotamente.

[Archivos candidatos](candidatos.txt) · [Evidencias](evidencias.txt) · [Plan de transición](conciliacion.md) · [Recuperación](../fase-6b-recuperacion.md)

## Dirección definitiva del proyecto personal

La tienda y el CMS usan exclusivamente `https://nexbyteshop.web.app` como origen público. No se requiere comprar un dominio ni configurar DNS. Se conserva el `authDomain` de Firebase para el SDK. La URL del Worker se usa por separado para las imágenes y puede utilizar la ruta `workers.dev` asignada por Cloudflare.

## Resultado del acceso de lectura

| Servicio | Observación |
|---|---|
| Firebase | Proyecto activo nexbyteshop-5e1a1. Coinciden la aplicación y la clave local. La clave no se incluye en el informe. |
| Hosting | El target local tienda apunta a nexbyteshop, sitio de usuario confirmado en [nexbyteshop.web.app](https://nexbyteshop.web.app/). El sitio predeterminado del proyecto es distinto. firebase.json y firebase.template.json usan tienda, dist y firestore.rules. |
| Authentication | Correo y contraseña habilitados. Autenticación anónima desactivada. Entre los dominios consultados, nexbyteshop-5e1a1.web.app y nexbyteshop-5e1a1.firebaseapp.com están autorizados. nexbyteshop.web.app y nexbyteshop.firebaseapp.com están ausentes. Validar el acceso directo al CMS desde nexbyteshop.web.app. La ausencia por sí sola no demuestra un fallo de contraseña. |
| Firestore | La lectura pública sigue devolviendo diez productos con stock y minStock, ninguno con available. El catálogo carece de revisión. sync/catalog y quotes/current devolvieron 404. Las reglas activas difieren de las del repositorio. |
| Cloudflare | Wrangler no estaba instalado en el proyecto ni disponible en el PATH. Se comprobó Wrangler 4.177.0 desde una instalación temporal externa. whoami informó sesión ausente. No había perfiles configurados. La consulta de información del bucket requirió autenticación. |
| Worker y R2 | El manifiesto local propone nexbyteshop-r2-upload y el binding BUCKET para nexbyteshop. No se han podido confirmar la cuenta, el inventario de Workers, el bucket, la ruta habilitada o el dominio efectivo. Su existencia queda sin determinar. |

## Configuración y ensayo independiente

La [plantilla de entorno](entorno.example) se copió en .env.6b1.local con permisos 0600. La copia local se excluye de Git. No se alteró el .env existente. Cargarla explícitamente en una subshell de Bash evita dejar cambios en la sesión. El preflight se ejecuta desde NexbyteShop.

```bash
( . ./.env.6b1.local && npm run preflight )
```

| Variable | Estado preparado |
|---|---|
| PUBLIC_R2_UPLOAD_URL | Pendiente de un origen HTTPS verificado, sin ruta /upload ni barra final. Se toma del proceso. |
| PUBLIC_R2_BASE | Vacía de forma explícita para preservar /img/ local. |
| NEXBYTE_WORKER_ORIGIN | Derivada del origen de subida para la CSP. Queda vacía mientras no se confirme. |
| ALLOWED_ORIGINS | https://nexbyteshop.web.app para la comprobación local. También deberá configurarse en el Worker al autorizarlo. |
| ADMIN_UID | Pendiente de inyección privada desde el gestor de secretos. Validar el administrador y el documento admins activo. No usar un prefijo público ni incluir identificadores en Git. |

El entorno local independiente se ejecuta con `npm run test:r2-local` después de instalar ambos lockfiles. Usa workerd con Miniflare, bucket efímero nexbyte-6b-local, origen de prueba, autenticación sintética y tráfico externo interceptado. Se comprobó CORS, rechazo de sesión ausente, subida, lectura idéntica del WebP, rechazo de sobrescritura y redirección, revocación, eliminación y 404 posterior. Ningún recurso de Cloudflare fue creado o modificado.

## Pruebas y preflight

- Ambas instalaciones limpias mediante npm ci con caché, scripts de instalación deshabilitados y lockfiles v3 válidos. Las seis entradas sin URL propia del lockfile principal son componentes opcionales incluidos en el paquete WASI de Tailwind. Se verificó el árbol de SVGO con las dos excepciones documentadas en [6A](../fase-6a.md).
- npm audit del proyecto y del Worker devolvieron cero avisos. Ambos resultados corresponden a sus propios árboles, sin incluir la CLI temporal.
- **140/140** más integración con Auth y Firestore emulados. Son las mismas 140 de 6B y 11 más que las 129 de 5.1. El ensayo de pausa se registró por separado. Tipos sin diagnósticos. Persiste el aviso de Vite de paquetes superiores a 500 kB.
- Configuración original, salida 1 por tres variables pendientes. Con la plantilla local, salida 1 por el origen de subida y ADMIN_UID. Con datos sintéticos en una instalación aislada, salida 0. Esta última compilación no es apta para publicar.
- El ensayo local de [reglas de pausa](firestore-pausa.rules) bloqueó lecturas del catálogo, inventario y autorización de cotización, además de escrituras de productos y pedidos, para visitante y administrador de cliente. La regla temporal no forma parte de la configuración de publicación.

## Primer punto de restauración propuesto

**Asunto sugerido** — `Prepara NexbyteShop para la migración coordinada de la fase 6C`.

Rama master sin historial. La raíz Git es la carpeta superior de NexbyteShop. El [manifiesto](candidatos.txt) contiene el conjunto completo con rutas relativas a la raíz y hashes de los archivos, excepto el hash del propio manifiesto. Incluye los dos .gitignore, ambas plantillas originales, los dos lockfiles, los activos, las pruebas y los documentos de transición. Se revisaron las cuatro capturas, que muestran la tienda pública. Las únicas coincidencias del análisis de patrones fueron dos URL ficticias en pruebas de validación. No se encontraron coincidencias con valores privados locales. Esta revisión reduce el riesgo y no sustituye la revisión del índice antes de confirmar.

Se verificaron las exclusiones de archivos de entorno, credenciales, respaldos, hojas privadas, estado de Wrangler, registros, ZIP, dist y node_modules. No se agregaron archivos al índice. El punto de restauración Git aún no existe. Tras recibir autorización, comprobar otra vez la lista y los hashes, revisar el índice y registrar el SHA del primer commit. Una etiqueta o un push requieren autorización separada.

## Intervención y autorizaciones pendientes

1. **Lectura de Cloudflare.** Habilitar una sesión local autorizada para la cuenta correcta, con lectura de Workers y R2. No enviar tokens al chat. Comprobar whoami en privado, el inventario de Workers y la configuración de rutas en el panel, y consultar `wrangler r2 bucket info nexbyteshop`. Confirmar el subdominio de la cuenta y si la ruta está habilitada. El [formato de workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) no acredita una URL disponible. No adivinarla ni insertarla en la CSP.
2. **Configuración privada local.** Inyectar el origen verificado y ADMIN_UID y repetir el preflight. Comprobar si el flujo de Auth requiere autorizar nexbyteshop.web.app. Cualquier alta de dominio constituye una escritura remota.
3. **Git.** Revisar los candidatos y autorizar expresamente el primer commit local. No se requiere crear un remoto para contar con ese punto de restauración.
4. **Escrituras remotas.** Solicitar autorización específica antes de aprovisionar un entorno Cloudflare independiente, configurar secretos y orígenes, publicar un Worker o realizar operaciones de imagen de prueba. No reutilizar el bucket comercial para los ensayos.
5. **Ventana 6C.** Aprobar respaldo recuperable, conciliación y control de accesos antes de cambiar servicios. La transición requiere pausa efectiva a nivel de Firestore, cierre de escritores IAM, proyección sin cantidades verificada antes de abrir el acceso, reglas compatibles y tienda coordinada. Mantener la pausa en caso de fallo. Las copias ya descargadas no pueden retirarse mediante reglas.
