# Checklist de consola (Spark + Cloudflare Free)

Pasos manuales que acompañan a la Fase 0. No hay Cloud Functions, Storage, MFA de Identity Platform, alertas de presupuesto ni `gcloud firestore export`.

## Firebase Auth

- [ ] **Protección de enumeración de correo** (Email Enumeration Protection) activada en Authentication → Settings.
- [ ] **2FA de la cuenta administradora**: activa la verificación en dos pasos en la cuenta de Google que administra el proyecto (no es MFA de Identity Platform).
- [ ] Validar el acceso del CMS desde `nexbyteshop.web.app` y revisar si debe autorizarse en Authentication. Reservar `localhost` para pruebas locales.
- [ ] Revisar las restricciones de la clave web para `https://nexbyteshop.web.app/*`. Conservar el `authDomain` configurado en el SDK y verificar las rutas de autenticación antes de modificar restricciones.

## Firebase Hosting

- [ ] `firebase hosting:channel:list` para revisar canales de preview activos y borrar los que no uses.
- [ ] Todo despliegue de producción usa `npm run deploy` (`firebase deploy --config firebase.deploy.json --only hosting,firestore`). `firebase.json` queda solo para emuladores y comandos por defecto; no lo uses para publicar.
- [ ] Antes de compilar para producción, define `PUBLIC_R2_UPLOAD_URL` (URL del Worker; en el build local apareció vacío) y `PUBLIC_R2_BASE`. Sin la primera, `/admin` no puede subir imágenes y el host del Worker no entra en la CSP.
- [ ] Tras el primer despliegue con CSP `Report-Only`, revisa en DevTools de la tienda (GTM/Analytics) y de `/admin` (Auth + subida R2) los reportes; si hay píxeles bloqueados, valora añadir `https://*.google-analytics.com` a `img-src` antes de pasar a enforcing.

## App Check y Firestore

- [ ] App Check en modo **Monitor** para la app web (no forzar todavía). Si más adelante se fuerza en Firestore, el Worker necesitará una credencial de mínimo privilegio para leer `catalogs/storefront`.
- [ ] Storage sin inicializar (no crear `storage.rules`).
- [ ] Revisa los índices y reglas con `firestore.rules` versionado.

## Respaldos (Spark, sin export administrado)

- [ ] Export JSON **manual** de Firestore guardado **fuera** del repo y de Firebase (por ejemplo, tu equipo o un almacenamiento personal). No uses `gcloud firestore export` ni Cloud Functions.
- [ ] Vigila la cuota diaria de lecturas de Spark al hacer el export (lee colección por colección en horas de poco tráfico y no lo repitas el mismo día).
- [ ] Repite el export antes de cambios grandes de catálogo y al menos una vez al mes.

## Cloudflare (Workers/R2 Free)

- [ ] Para el Worker de producción, usar `ALLOWED_ORIGINS=https://nexbyteshop.web.app` y proporcionar `ADMIN_UID` de forma privada.
- [ ] Revisa en el panel de Workers las peticiones diarias (límite diario 100 000 en Free), en R2 el almacenamiento/clase A/clase B, y que no haya escrituras KV/D1 por petición usadas como contador.
- [ ] Sin dominio propio no hay reglas WAF de zona: el límite de tasa del Worker es por isolate y en memoria (ver `docs/r2.md`).

## Monitoreo de cuotas (sustituye a las alertas de presupuesto)

- [ ] Revisión semanal: Firestore (lecturas/escrituras/borrados diarios), Hosting (GB transferidos), Auth (inicios de sesión), Analytics.
- [ ] Revisión semanal: Worker (peticiones y errores 4xx/5xx) y R2 (almacenamiento y operaciones).
- [ ] Revisión mensual de la cuenta de Cloudflare/Firebase para detectar consumo anómalo antes de acercarse a los topes gratuitos.
