# Excepciones de seguridad y auditoría de dependencias

> Actualización del 27 de diciembre de 2026. La [fase 6A](fase-6a.md) pasó 138 pruebas y la integración local. npm audit informó cero avisos en el lockfile actualizado. La [lista de lanzamiento](fase-6a-checklist.md) recoge los bloqueos pendientes. El contenido siguiente corresponde a la fase anterior.

Registro de hallazgos de `npm audit` que se aplazan de forma consciente, con su motivo y la condición para revisarlos. Fecha de la auditoría: 2026-12-24. Node de referencia: 24 LTS (`.nvmrc`).

## `npm audit` — 6 vulnerabilidades (4 moderadas, 2 altas)

Todas provienen de una única cadena transitiva de compilación: `astro` → `svgo` → `css-select` → `css-what` / `domutils`. Ninguna se incluye en el bundle que recibe el navegador: `astro`, `@astrojs/react`, `svgo`, `css-select`, `css-what` y `domutils` se usan solo en tiempo de build (procesado de imágenes/SVG de Astro). El proyecto no usa `astro:assets` ni `Image` de Astro, por lo que en la práctica `svgo` ni siquiera se ejecuta con contenido del usuario.

| Paquete | Versión instalada | Rango afectado | Severidad | Tipo | Dependiente | Arreglo disponible |
| --- | --- | --- | --- | --- | --- | --- |
| `domutils` | 3.2.2 | `<=4.0.2` | Alta | Build (transitiva) | `css-select` | Requiere `astro@5.15.9` |
| `css-what` | 7.0.0 | `2.0.0 - 8.0.0` | Moderada | Build (transitiva) | `css-select`, `svgo` | Requiere `astro@5.15.9` |
| `css-select` | 6.0.0 | `<=6.0.0` | Alta | Build (transitiva) | `svgo` | Requiere `astro@5.15.9` |
| `svgo` | 4.1.0 | `>=2.0.0` | Moderada | Build (transitiva) | `astro` | Requiere `astro@5.15.9` |
| `astro` | 7.5.3 | `>=5.16.0` | Moderada | Build (directa) | — | `astro@5.15.9` (cambio mayor) |
| `@astrojs/react` | 7.1.11 | `>=7.1.11` | Moderada | Build (directa) | `astro` | `@astrojs/react@7.1.10` (cambio mayor) |

Avisos incluidos:

- `domutils`: GHSA-42h4-gpjh-8xhf, GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762, GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp, GHSA-67qx-9g9r-35qr (CPU/stack excesivos con documentos o selectores muy anidados).
- `css-what`: GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff (reemisión de delimitadores CSS y agotamiento de pila con selectores muy anidados).
- `astro` y `@astrojs/react`: dependen de las versiones vulnerables de `svgo`/`astro`.

### Por qué se difiere el cambio mayor

El único arreglo que npm propone (`npm audit fix --force`) **degrada** `astro` de 7.5.3 a 5.15.9 y `@astrojs/react` de 7.1.11 a 7.1.10. Eso rompe el stack acordado (Astro 7 + `@astrojs/react` 7 + Vite 8) y obliga a un downgrade mayor no planificado. La hoja de ruta prohíbe actualizaciones mayores de Astro/React en la Fase 1, y el riesgo real es bajo porque:

1. La cadena vulnerable solo se ejecuta al compilar, nunca en el navegador ni en el Worker.
2. El contenido que se compila es del repositorio (no hay SVG ni HTML de usuarios externos que lleguen a `svgo`).
3. El despliegue es estático (`dist/`), sin servidor Astro en producción.

### Condición de revisión

Revisar cuando `astro` publique una versión 7.x con `svgo`/`css-select`/`domutils` actualizados (o al planificar la siguiente actualización mayor del stack). Mientras tanto, no ejecutar `npm audit fix --force` ni fijar versiones por debajo de las actuales.

## Notas de cierre de Fase 0

- `DELETE /upload` del Worker: `src/services/r2.ts` solo llama a `POST /upload`; el CMS no usa `DELETE`. Se conserva la implementación con sus validaciones actuales (JWT + `ADMIN_UID`, clave estricta en `products/` e `img/`, rate limit compartido) documentada en `docs/r2.md` para operaciones manuales/futuras, no como ruta activa del panel.
- `engines.node` en `package.json`: `>=24.12.0 <25`, alineado con `.nvmrc` (`24`) y con el requisito real de `@firebase/rules-unit-testing` 6.0.0 (`>=24.12.0`). Arriba se descarta Node 26 porque no es la versión fijada en `.nvmrc` ni la que usará CI.
