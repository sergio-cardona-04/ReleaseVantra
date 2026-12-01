# ReleaseVantra

Plataforma SaaS B2B multiempresa para gestionar versiones, aprobaciones y ejecuciones controladas de GitHub Actions. El objetivo final es que Astera Digital y FaroWare Systems operen desde una misma URL, con datos aislados, cinco roles y trazabilidad por organización.

**Estado actual: Fase A7 — integración GitHub App implementada; activación externa pendiente.** La API conecta instalaciones mediante OAuth con PKCE y prueba de autoridad, vincula repositorios con cuotas A5, sincroniza workflows y verifica SHA/ref mediante GitHub REST. Conserva sesiones, CSRF, RBAC, RLS, snapshots A6 y Outbox transaccional. El dashboard A2 conserva sus mocks hasta A10. No hay dispatch, workers ni AWS; APPROVED sigue siendo autorización empresarial. No se ha ejecutado un smoke contra una App real: falta configuración legítima.

La landing está en `/`. Usa `/register` para crear cuenta/empresa, `/login` para entrar y `/account` para gestionar tu sesión, organización activa e invitaciones ADMIN. **«Explorar demostración»** lleva a `/app`, con roles y datos ficticios que no conceden permisos reales. Recuperación y verificación por correo aún no están disponibles.

**Persistencia A3 conservada y extendida hasta A7:** PostgreSQL en Compose `releasevantra`, Prisma, 27 tablas, ocho migraciones, RLS y seed idempotente. La octava añade intentos OAuth, evidencia y revisiones sin modificar las siete anteriores. Consulta el [informe A7](docs/fase_a7/a7-report.md), [API A7](docs/fase_a7/api.md), [registro y operación de la App](docs/fase_a7/github-app.md), [arquitectura y seguridad](docs/fase_a7/architecture-security.md) y [recursos/verificación](docs/fase_a7/resources-verification.md). Se conservan el [informe A6](docs/fase_a6/a6-report.md), [API A6](docs/fase_a6/api.md), [informe A5](docs/fase_a5/a5-report.md), [cuotas](docs/fase_a5/quotas.md), [informe A4](docs/fase_a4/a4-report.md) y [uso local](docs/fase_a4/local-environment.md).

Para preparar persistencia desde cero, después de `npm ci`:

```bash
npm run db:init
npm run db:up
npm run db:prepare
npm run db:generate
npm run db:migrate
npm run db:seed
npm run db:test
npm run test:auth
npm run test:business
npm run test:approvals
npm run test:github
```

Docker requiere motor Linux; PostgreSQL escucha en `127.0.0.1:55432`. Si ya existe `.env`, omite `db:init`. Contraseñas generadas localmente, nunca versionadas.

## Requisitos

- Node.js **24.10+ de la línea 24**, o **26.x**, con npm **11.x**. `.nvmrc` selecciona la línea 26. Usa un parche mantenido de la línea elegida.
- Git para control de versiones.
- Windows, macOS o Linux. Los comandos npm se ejecutan desde la raíz del repositorio.
- Puertos locales 3000 (API), 5173 (web) y, opcionalmente, 4173 (vista previa).

Docker, PostgreSQL, AWS y credenciales GitHub no son necesarios en A1 ni A2.

## Empezar desde cero

```bash
npm ci
npm run dev
```

Abre **http://127.0.0.1:5173** para ver la landing. En **http://127.0.0.1:5173/app/settings** se comprueba **http://127.0.0.1:5173/api/health**, que Vite redirige al backend **http://127.0.0.1:3000/api/health**. Debe mostrar “API conectada”. La respuesta de salud es:

```json
{ "status": "ok" }
```

`npm run dev` compila primero el paquete compartido y mantiene sus tipos, la API y Vite en modo de desarrollo. `Ctrl+C` detiene los procesos. Un fallo o cierre de uno detiene el resto.

La landing/demostración y salud funcionan sin PostgreSQL; los flujos reales de A4 requieren prepararlo con los comandos anteriores. Para personalizar puertos u otros valores, copia opcionalmente `apps/api/.env.example` a `apps/api/.env` y `apps/web/.env.example` a `apps/web/.env`. Si cambias `PORT`, actualiza también `API_PROXY_TARGET`. Reinicia el desarrollo después de cambiar la configuración. En desarrollo la API lee selectivamente DATABASE_URL y AUTH_DATABASE_URL del .env raíz, sin importar secretos administrativos. Más detalles en [desarrollo](docs/development.md).

## Comandos

| Comando                           | Resultado                                                       |
| --------------------------------- | --------------------------------------------------------------- |
| `npm ci`                          | Instala exactamente las versiones del lockfile                  |
| `npm run dev`                     | Inicia todos los workspaces en desarrollo                       |
| `npm run dev:api`                 | Inicia solo la API                                              |
| `npm run dev:web`                 | Inicia solo Vite                                                |
| `npm run typecheck`               | Verifica shared, API, web y configuración/pruebas E2E           |
| `npm run lint`                    | Ejecuta ESLint sin advertencias permitidas                      |
| `npm run format`                  | Formatea el repositorio con Prettier                            |
| `npm run format:check`            | Verifica formato sin modificar archivos                         |
| `npm run test:business`           | Pruebas empresariales A5 con HTTP y PostgreSQL temporal         |
| `npm run test:approvals`          | Solicitudes y decisiones A6, PostgreSQL temporal y concurrencia |
| `npm run test:github`             | A7 HTTP/PostgreSQL y transporte GitHub sintético, sin secretos  |
| `npm run test:github:real`        | Smoke externo opcional, requiere App y activación explícita     |
| `npm run test:auth`               | Pruebas HTTP reales A4 en una base temporal independiente       |
| `npm run db:test`                 | Integridad A3 en PostgreSQL temporal, con ocho migraciones      |
| `npm test`                        | Ejecuta pruebas HTTP y de configuración con Vitest/Supertest    |
| `npx playwright install chromium` | Instala el navegador de pruebas, una vez por entorno            |
| `npm run test:e2e`                | Verifica en Chromium la pantalla, proxy, errores y recuperación |
| `npm run build`                   | Compila shared, API y web, en ese orden                         |
| `npm run check`                   | Ejecuta formato, lint, tipos, pruebas de API y compilación      |
| `npm run start:api`               | Ejecuta la API compilada; requiere `npm run build` previo       |
| `npm run preview:web`             | Sirve el frontend compilado en http://127.0.0.1:4173            |

Las pruebas E2E crean una base temporal independiente y arrancan/detienen API compilada y preview web en 3000 y 5173; requieren PostgreSQL activo y roles preparados. Detén antes `npm run dev`; la prueba se niega a reutilizar procesos ajenos. En Linux CI, `npx playwright install --with-deps chromium` prepara también las dependencias del sistema.

Para comprobar los artefactos compilados, ejecuta `npm run build`, después `npm run start:api` en una terminal y `npm run preview:web` en otra. Vite preview incluye un proxy local; no es un servidor de producción.

## Stack

| Área            | Preparado en A1–A7                                                  | Reservado para después                  |
| --------------- | ------------------------------------------------------------------- | --------------------------------------- |
| Monorepositorio | npm workspaces + TypeScript estricto                                | —                                       |
| Frontend        | React 19, Vite 8, Tailwind CSS 4, Router, Radix, shadcn/ui y Lucide | Conexión empresarial con APIs en A10    |
| Backend         | Express 5, Zod, sesiones, CSRF, RBAC, negocio A5–A6 y GitHub A7     | Ejecuciones/dispatch A8                 |
| Contratos       | `@releasevantra/shared`, identidad, negocio y aprobaciones          | Contratos futuros de ejecuciones        |
| Calidad         | ESLint 10, Prettier 3, Vitest 5, Supertest 7, Playwright            | Verificación de producción y despliegue |
| Persistencia    | PostgreSQL 17.12, Prisma 7.10.1, RLS, Outbox/jobs modelados         | Publicación DynamoDB y workers          |
| Integraciones   | GitHub App/REST, OAuth PKCE, repositorios y evidencia Git           | Activación real, dispatch y webhooks    |
| Infraestructura | Compose local y CI de verificación/persistencia                     | AWS en tarea B                          |

TypeScript está fijado en **6.0.3** por compatibilidad con `typescript-eslint` 8.74.0; las versiones exactas están en los manifiestos y `package-lock.json`.

## Arquitectura y estructura

```text
ReleaseVantra/
├── apps/
│   ├── api/
│   │   ├── prisma/             # Modelo, migraciones y seed A3
│   │   ├── scripts/            # Roles, migraciones y pruebas aisladas
│   │   ├── prisma.config.ts
│   │   ├── src/
│   │   │   ├── infrastructure/database/ # Cliente y contexto RLS
│   │   │   ├── config/          # Validación del entorno
│   │   │   ├── middleware/      # Errores HTTP y rutas inexistentes
│   │   │   ├── modules/identity/ # Identidad, sesiones, RBAC y seguridad HTTP A4
│   │   │   ├── modules/business/ # Rutas, servicios y transacciones empresariales
│   │   │   ├── modules/approval-policies/ # Políticas vigentes A6
│   │   │   ├── modules/deployment-requests/ # Envío, folios y snapshots A6
│   │   │   ├── modules/approvals/ # Decisiones y estados A6
│   │   │   ├── modules/github/    # App, OAuth, repositorios, workflows y verificación A7
│   │   │   ├── modules/health/  # Router y controlador de salud
│   │   │   ├── app.ts           # Aplicación sin abrir puertos
│   │   │   └── server.ts        # Arranque y cierre ordenado
│   │   └── tests/              # Pruebas HTTP/configuración
│   └── web/
│       └── src/
│           ├── components/     # UI compartida y React Bits
│           ├── layouts/        # Áreas pública y empresarial
│           ├── mocks/          # Datos tipados de demostración
│           ├── pages/          # Rutas públicas y módulos empresariales
│           ├── lib/            # Cliente HTTP, navegación y utilidades
│           ├── app.tsx         # Router público y empresarial
│           ├── main.tsx        # Entrada React
│           └── styles.css      # Tokens, responsive y Tailwind; base mínima
├── packages/shared/src/        # Contratos de salud, identidad y negocio
├── tests/e2e/                  # Comunicación real web/API y errores
├── docs/                       # Documentos generales y carpetas por fase
│   ├── fase_a1/                # Arquitectura inicial e informe A1
│   ├── fase_a2/                # Acuerdo, implementación y evidencia A2
│   ├── fase_a6/                # Solicitudes, políticas, decisiones, concurrencia e informe A6
│   ├── fase_a7/                # App, API, evidencia Git, pruebas e informe A7
│   ├── fase_a5/                # API empresarial, cuotas, seguridad e informe A5
│   ├── fase_a4/                # Identidad, API, privilegios, invitaciones e informe A4
│   ├── fase_a3/                # Modelo, seguridad, operación, DynamoDB e informe A3
│   ├── development.md          # Convenciones generales
│   └── requirements.md         # Requisitos y alcance de todas las fases
├── scripts/                    # Notificación Windows solicitada
├── .github/workflows/ci.yml    # Verificaciones, sin despliegues
├── compose.yaml               # Proyecto único releasevantra, PostgreSQL
├── .env.example               # Variables de persistencia, sin secretos
├── package.json
├── package-lock.json
└── tsconfig*.json
```

El backend es un monolito modular. La web presenta información y consulta la API; el servidor aplica sesiones, validación, permisos y aislamiento en PostgreSQL; el dashboard conectará sus módulos empresariales en A10. El paquete compartido no depende de React ni de Express. No se crean directorios vacíos para funcionalidades futuras.

## Documentación y siguiente fase

- [Arquitectura y decisiones A1](docs/fase_a1/architecture.md).
- [Convenciones y configuración](docs/development.md).
- [Referencias, requisitos y alcance por fase](docs/requirements.md).
- [Informe de implementación y verificaciones A1](docs/fase_a1/a1-report.md).
- [Diseño, componentes y rutas A2](docs/fase_a2/implementation.md).
- [Informe de implementación y verificaciones A2](docs/fase_a2/a2-report.md).
- [Informe y verificaciones A5](docs/fase_a5/a5-report.md).
- [Informe y verificaciones A6](docs/fase_a6/a6-report.md).
- [Informe y verificaciones A7](docs/fase_a7/a7-report.md).
- [API y contratos A7](docs/fase_a7/api.md).
- [Activación manual y smoke GitHub](docs/fase_a7/github-app.md).
- [API, permisos y contratos A6](docs/fase_a6/api.md).
- [API, permisos y JSON A5](docs/fase_a5/api.md).
- [Informe y verificaciones A4](docs/fase_a4/a4-report.md).
- [Invitaciones, roles y plazas A4](docs/fase_a4/invitations-rbac.md).
- [Informe, pruebas y limitaciones A3](docs/fase_a3/a3-report.md).
- [Seguridad PostgreSQL y RLS](docs/fase_a3/security.md).
- [Diseño DynamoDB, sin AWS operativo](docs/fase_a3/dynamodb-design.md).
- [Avisos de terceros](docs/third-party-notices.md).
- [Registro de cambios](CHANGELOG.md).

Los documentos de cada fase se guardan en `docs/fase_<letra><numero>/`, por ejemplo, `docs/fase_a1/` o `docs/fase_b1/`. Los documentos generales o independientes de una fase se guardan directamente en `docs/`. Esta convención se aplica también a la documentación futura.

A2 incorpora UX/UI, navegación, shadcn/ui, Radix y Lucide sobre la base React/Tailwind y el alias `@/`. A3 incorpora persistencia; A4, identidad; A5, negocio/cuotas; A6, solicitudes/aprobaciones; A7, GitHub App y evidencia remota. A8 conserva dispatch/webhooks; A9, publicación de auditoría/workers. AWS y la aplicación PaaS mantienen sus alcances posteriores.

El workflow de CI comprueba formato, lint, tipos, pruebas, build, PostgreSQL, identidad, A5, A6, A7 aislada y E2E en Node 24 y 26. No requiere secretos GitHub ni ejecuta el smoke real. A6 está fusionada mediante PR #4 en `dd8bbb3`, con CI main `46569710531` aprobado en ambas versiones. A7 permanece local en `feat/008-fase-a7`, sin commit/push ni CI remoto de estos cambios.

La notificación de finalización solicitada usa una ventana de Windows y se puede repetir con `powershell.exe -NoProfile -STA -File scripts/notify-completion.ps1`. No se instala una tarea programada ni se cambia la configuración del sistema.
