# Convenciones y entorno de desarrollo

## Organización

- Documentación por fase en `docs/fase_<letra><numero>/`, con letra minúscula (por ejemplo, `docs/fase_a1/` o `docs/fase_b1/`). Documentos generales o independientes de una fase directamente en `docs/`. Aplicar esta convención en tareas futuras aunque el prompt no la repita; al mover documentos, actualizar sus referencias.
- Archivos y carpetas: `kebab-case`; componentes exportados en `PascalCase` (por ejemplo, función `App` en `app.tsx`). Funciones/variables en `camelCase`, tipos e interfaces en `PascalCase`.
- Módulos por capacidad en `apps/api/src/modules`. Rutas traducen HTTP; servicios de dominio contienen las reglas; Prisma transaccional e IdentityStore contienen el acceso a datos. Ninguna capa empresarial debe confiar en un organization_id enviado por el cliente.
- Contratos comunes en shared, sin dependencias de framework, Prisma o infraestructura. No exportar secretos, modelos de persistencia completos o tipos internos indiscriminadamente.
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` y verificación de símbolos sin usar activos. Evitar `any`; tratar entradas externas como `unknown` hasta validarlas.
- Imports de tipos con `import type`. Extensiones `.js` en imports relativos NodeNext del backend/shared; alias `@/` disponible en la web para A2/shadcn/ui.
- UTF-8, dos espacios, punto y coma y comillas simples conforme a Prettier. `.gitattributes` normaliza LF aunque Git local tenga autocrlf activado.

## Configuración

| Ubicación       | Variable              | Predeterminado          | Uso                                               |
| --------------- | --------------------- | ----------------------- | ------------------------------------------------- |
| `apps/api/.env` | `NODE_ENV`            | `development`           | `development`, `test` o `production`              |
| `apps/api/.env` | `HOST`                | `127.0.0.1`             | Interfaz de escucha de API                        |
| `apps/api/.env` | `PORT`                | `3000`                  | Puerto entero de 1 a 65535                        |
| `apps/api/.env` | `SHUTDOWN_TIMEOUT_MS` | `10000`                 | Cierre, entero de 1 a 60000 ms                    |
| `apps/web/.env` | `WEB_PORT`            | `5173`                  | Puerto de desarrollo Vite                         |
| `apps/web/.env` | `API_PROXY_TARGET`    | `http://127.0.0.1:3000` | Destino HTTP(S) del proxy local, sin credenciales |

Los procesos iniciados con npm workspaces usan el directorio de su workspace. La API carga `.env` con `node --env-file-if-exists=.env`; valores del entorno del proceso prevalecen sobre el archivo. Vite utiliza sus archivos `.env`, `.env.local` y de modo correspondientes; las variables del proceso también prevalecen. El `.env` raíz se reserva a persistencia local A3 (Compose, scripts y Prisma), se genera con `npm run db:init`; en development la API importa selectivamente DATABASE_URL/AUTH_DATABASE_URL, sin secretos de administración. En test/production se proporcionan explícitamente por entorno; la web nunca recibe URLs SQL. Reinicia al cambiar configuración. Consulta [el entorno de persistencia A3](fase_a3/local-environment.md).

Los ejemplos pueden versionarse. `.env` y variantes reales, llaves y certificados quedan ignorados. Las variables `VITE_*` se incorporan al código del navegador: solo pueden contener información pública. Configurar una variable en el servidor de una web ya compilada no modifica su bundle; el proxy es configuración de Vite local, no una integración de producción.

npm 11.19.1 controla los scripts de instalación mediante `allowScripts`. Se autorizan `esbuild@0.28.2` (verificación de binario) y `prisma@7.10.1`, `@prisma/engines@7.10.1`, `@prisma/client@7.10.1` (herramientas y generación ORM) en el `package.json` del proyecto; no se modificó la configuración global. Si una actualización cambia esa versión, revisa sus scripts y el cambio de autorización junto con el lockfile.

Si 3000 o 5173 están ocupados, identifica y detén tu proceso o configura otros puertos. Vite usa `strictPort` para evitar cambios silenciosos de URL. Las pruebas E2E usan 3000 y 5173 deliberadamente y no reutilizan servidores existentes.

## Pruebas y errores

- A2 organiza la presentación en `apps/web/src/pages`, `layouts`, `components`, `hooks` y `mocks`. Los componentes animados están limitados al hero y se cargan de forma diferida. Consulta [la arquitectura visual A2](fase_a2/implementation.md).
- `components.json` define los alias y convenciones shadcn/ui. Las primitivas accesibles de Radix se comparten mediante componentes locales; los tokens semánticos se centralizan en `styles.css`.
- Los mocks se mantienen separados de `lib/health.ts`. Organización, rol y plan son selectores de demostración en memoria; no constituyen sesiones, autorización ni aislamiento real.
- A4 conecta acceso/registro/invitaciones y añade /account para sesión y organización reales; /app sigue usando exclusivamente mocks. Ver [seguridad A4](fase_a4/architecture-security.md), [contratos](fase_a4/api.md) y [operación/pruebas](fase_a4/local-environment.md).
- La consulta de salud heredada está en `/app/settings`. Las pruebas originales mantienen validación HTTP, recuperación y rechazo de JSON inesperado; A2 añade navegación, formularios conceptuales, responsive y movimiento reducido.
- El acuerdo original de A2 se excluye del reformateo automático para conservar el archivo entregado por el usuario.

- Vitest/Supertest: `apps/api/tests/*.test.ts`. La aplicación se crea sin escuchar un puerto fijo; no se conectan bases o GitHub; las integraciones PostgreSQL van en suites separadas. Se verifican el contrato de salud, 404, ocultamiento de errores y rechazo de configuración inválida.
- Playwright: `tests/e2e/*.spec.ts`. Comprueba HTTP real a través de Vite y el estado de React, fallo recuperable y rechazo de respuesta inesperada. Utiliza API/web compiladas y una base temporal exclusiva; arranca y limpia los servidores de prueba sin watchers. Reportes/trazas quedan ignorados.
- `npm run check` es la puerta local/CI para formato, lint, tipos, pruebas de API y compilación. Ejecuta `npm run db:test`, `npm run test:auth` y E2E aparte con `npm run test:e2e -- --workers=2`, tras preparar PostgreSQL/roles e instalar Chromium.
- Cambios de API deben mantener respuestas JSON y no exponer stack traces. La configuración inválida muestra nombres de variables, sin valores. A4 valida entradas de identidad con Zod y aplica cookies, Origin/CSRF y permisos de servidor; la validación de módulos de negocio se añadirá en sus fases.
- A3 añade `npm run db:test`: PostgreSQL real, migraciones desde cero y fixtures en una base temporal exclusiva; requiere `db:up`, `db:prepare` y `db:generate`. Consulte [operación A3](fase_a3/local-environment.md) y [seguridad](fase_a3/security.md). `npm test` conserva pruebas sin base y valida el ejemplo de diseño DynamoDB.
- No afirmar que salud equivale a que las integraciones o los controles de seguridad funcionan. Son verificaciones distintas y corresponden a fases posteriores.

## Git y registro de cambios

La rama base es `main`. Para trabajo posterior se recomiendan ramas `feat/a2-...`, `fix/...` o `docs/...`, revisadas mediante pull request. Usar mensajes descriptivos, idealmente `feat:`, `fix:`, `test:`, `docs:` o `chore:`. Registrar cambios relevantes en `CHANGELOG.md` y decisiones/validaciones en la documentación de fase.

Esta entrega no realiza commits, pushes ni cambios de remotos automáticamente. El workflow solo se ejecutará en GitHub una vez que el propietario publique los archivos y active sus eventos.

## Backend empresarial A5

`npm run test:business` ejecuta HTTP con cookies/CSRF y PostgreSQL real en una base temporal propia. Ejecutar los comandos de integración secuencialmente: todos generan el mismo cliente Prisma local y lanzarlos juntos puede competir por su directorio. El CI ya los secuencia. No ejecutar builds mientras una E2E usa dist.

Hay seis migraciones; no modificar las anteriores. El contexto empresarial revalida sesión/rol dentro de la transacción y toma el bloqueo de organización compartido con A4. Consultar [arquitectura y privilegios A5](fase_a5/architecture-security.md), [API](fase_a5/api.md) y [pruebas](fase_a5/testing.md). Las conexiones HTTP siguen limitadas a app/auth; no usar admin/migrator en servicios.

## Solicitudes y decisiones A6

A6 agrega una séptima migración incremental sin modificar las seis anteriores y `npm run test:approvals`. Ejecutar esa suite secuencialmente con las otras para no competir por el cliente Prisma generado. Usa HTTP real y PostgreSQL temporal, con fixtures GitHub explícitos únicamente en la base temporal creada por el runner. No se conectan pantallas A2 ni se inventan recursos en desarrollo. Ver [contratos A6](fase_a6/api.md), [concurrencia](fase_a6/approvals-concurrency.md) y [pruebas](fase_a6/testing.md). A6 quedó fusionada mediante PR #4; el CI main `46569710531` aprobó Node 24/26. Los documentos históricos conservan el estado observado al redactarse.

## Integración GitHub A7

A7 añade una octava migración, `npm run test:github` y contratos shared sin cambiar el dashboard. Configurar secretos exclusivamente en `apps/api/.env` o el entorno del backend; la API no importa variables GitHub del `.env` raíz ni las comparte con Vite. El arranque sin App sigue permitido; utilizar la integración sin configuración devuelve 503 controlado. Ver [registro y rotación](fase_a7/github-app.md), [API](fase_a7/api.md), [seguridad](fase_a7/architecture-security.md) y [pruebas](fase_a7/testing.md).

Ejecutar A3–A7 secuencialmente; todas las suites SQL utilizan bases temporales propias y no dependen de GitHub real. `npm run test:github:real` queda fuera del CI y requiere App/instalación/repositorio propios autorizados y `GITHUB_ALLOW_REAL_SMOKE=1`. No afirmar validación externa basándose en el transporte sintético. A7 no despacha workflows ni recibe webhooks.
