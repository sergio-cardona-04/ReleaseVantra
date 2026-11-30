# Entorno local de persistencia — A3

PostgreSQL 17.12 y Prisma 7.10.1. Requiere Node/npm del repositorio y Docker Desktop con motor Linux activo. Desde la raíz:

```bash
npm ci
npm run db:init
npm run db:up
npm run db:prepare
npm run db:generate
npm run db:migrate
npm run db:seed
npm run db:test
npm run db:status
```

`db:init` genera `.env` sin imprimir secretos ni sobrescribir archivos. Si el entorno ya existe, continuar desde `db:up`. `db:prepare` crea/conserva roles y secretos faltantes, prepara `releasevantra` y `releasevantra_shadow`; solo transfiere la base inicial administrativa si está vacía. Rechaza bases ajenas o no vacías de otro propietario y no cambia tablas. Las migraciones utilizan al migrador, sin reset. El seed es una operación administrativa local confiable, prohibida con NODE_ENV=production: FORCE RLS protege también al propietario y el seed necesita crear identidades globales y empresas.

## Proyecto único y recursos

`compose.yaml` fija exactamente `name: releasevantra`. Los scripts añaden `-p releasevantra` para prevalecer sobre variables externas. Todos los servicios futuros deben permanecer en este mismo proyecto. A3 solo necesita PostgreSQL; Docker genera `releasevantra-postgres-1`, `releasevantra_default` y `releasevantra_postgres_data`, sin container_name, redes externas ni volúmenes compartidos.

Imagen oficial `postgres:17.12-bookworm`, también fijada por digest; datos en `/var/lib/postgresql/data`. Puerto `127.0.0.1:55432:5432` porque 5432 ya pertenece a otro servicio local. Límites: 512 MiB, una CPU, 40 conexiones y shared_buffers=64MB. UTC y reinicio unless-stopped. Healthcheck pg_isready comprueba disponibilidad, no aislamiento. Pool Prisma normal de hasta cinco conexiones; pruebas con una para comprobar limpieza de contexto.

Referencias: [imagen oficial](https://hub.docker.com/_/postgres), [PostgreSQL 17.12](https://www.postgresql.org/docs/17/release-17-12.html), [nombre Compose](https://docs.docker.com/reference/compose-file/version-and-name/) y [Prisma Config](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference).

## Variables y secretos

| Variable raíz           | Propósito                                           |
| ----------------------- | --------------------------------------------------- |
| POSTGRES_PORT           | Puerto loopback, 55432 predeterminado               |
| POSTGRES_PASSWORD       | Inicialización/admin, generado por db:init          |
| MIGRATION_DB_PASSWORD   | Propietario/migrador                                |
| APPLICATION_DB_PASSWORD | Aplicación sin DDL ni BYPASSRLS                     |
| PERMISSION_DB_PASSWORD  | Cuenta GRANT/REVOKE                                 |
| SEED_DEMO_PASSWORD      | Secreto local de demostración, mínimo 24 caracteres |
| DATABASE_URL            | URL de releasevantra_app                            |
| MIGRATION_DATABASE_URL  | URL del migrador contra desarrollo                  |
| SHADOW_DATABASE_URL     | URL del migrador contra shadow exclusiva            |

`db:prepare` genera secretos de 32 bytes aleatorios y URLs escapadas. El entorno del proceso prevalece. Scripts y Prisma cargan el `.env` raíz explícitamente; API/web no lo cargan automáticamente. En módulos futuros, proporcionar únicamente DATABASE_URL a la API mediante entorno o apps/api/.env, nunca credenciales de admin/migración ni variables VITE_*. A3 no conecta módulos HTTP ni mocks.

Las credenciales de inicialización de la imagen solo se aplican al crear un volumen vacío: editar `.env` no cambia la contraseña administrativa del clúster existente. Resolver discrepancias administrando la cuenta y actualizando configuración, sin borrar el volumen. Repetir seed conserva UUID, hashes y estados existentes; actualiza los valores canónicos de los planes y crea registros faltantes. No restablece contraseñas.

No publicar .env, URLs, respaldos ni hashes. Para validar Compose sin expandir secretos: `docker compose -p releasevantra config --quiet`.

## Administración

| Operación                                  | Comando                                                    |
| ------------------------------------------ | ---------------------------------------------------------- |
| Iniciar todos y esperar salud              | `npm run db:up`                                            |
| Detener todos, conservar datos             | `npm run db:stop`                                          |
| Reiniciar todos, conservar datos           | `npm run db:restart`                                       |
| Estado/healthcheck                         | `npm run db:status`                                        |
| Logs PostgreSQL                            | `npm run db:logs`                                          |
| Logs de todos                              | `docker compose -p releasevantra logs --tail 100`          |
| Inspeccionar contenedores                  | `docker inspect $(docker compose -p releasevantra ps -aq)` |
| Inspeccionar volumen                       | `docker volume inspect releasevantra_postgres_data`        |
| Consola administrativa local               | `npm run db:shell`                                         |
| Quitar contenedores/red, conservar volumen | `npm run db:down`                                          |
| Generar cliente, sin conexión              | `npm run db:generate`                                      |
| Aplicar migraciones versionadas            | `npm run db:migrate`                                       |
| Estado de migraciones                      | `npm run db:migration:status`                              |
| Crear migración de desarrollo              | `npm run db:migrate:dev -- --name descripcion`             |
| Seed local idempotente                     | `npm run db:seed`                                          |
| Pruebas en base independiente              | `npm run db:test`                                          |

Consulta de ejemplo:

```bash
docker compose -p releasevantra exec postgres psql -U releasevantra_admin -d releasevantra -c "SELECT o.name, p.code FROM organizations o JOIN subscriptions s ON s.organization_id=o.id JOIN plans p ON p.id=s.plan_id ORDER BY o.name;"
```

Revisar el SQL generado al crear migraciones: conservar CHECK, funciones, triggers, índices parciales, permisos y RLS. La shadow es desechable y exclusiva de migrate dev; nunca apuntarla a desarrollo. No usar db push ni aceptar un reset de una base con datos. Las cuatro migraciones entregadas se aplican con migrate deploy sin reset, después de preparar roles. La cuarta solo añade funciones/triggers, sin modificar filas existentes. En otra base, revisar administrativamente incidentes/ejecuciones y permisos workflow/ambiente antes de aplicarla: los triggers protegen nuevas escrituras, no reparan inconsistencias históricas por sí solos. En la base local se comprobó que no existían inconsistencias antes de migrar.

`npm ci`, dev y build no inician, borran ni migran PostgreSQL. Build/typecheck generan el cliente sin conectarse. Las pruebas de persistencia exigen servicio y roles, crean una base releasevantra_test_<UUID> y eliminan exclusivamente la creada en esa invocación tras verificar nombre/propietario. No ejecutan fixtures sobre desarrollo. Health sigue independiente de PostgreSQL.

## Respaldo y restauración

Crear `.local/backups` (ignorado). Escribir el respaldo dentro del contenedor evita corrupción por redirección binaria de PowerShell clásico:

```bash
docker compose -p releasevantra exec -T postgres pg_dump -U releasevantra_admin -d releasevantra -Fc -f /tmp/releasevantra.backup
docker compose -p releasevantra cp postgres:/tmp/releasevantra.backup .local/backups/releasevantra.backup
```

Restaurar en una base nueva, cuyo nombre esté libre, nunca sobre desarrollo:

```bash
docker compose -p releasevantra exec -T postgres createdb -U releasevantra_admin -O releasevantra_migrator releasevantra_restore_check
docker compose -p releasevantra cp .local/backups/releasevantra.backup postgres:/tmp/releasevantra.restore.backup
docker compose -p releasevantra exec -T postgres pg_restore -U releasevantra_admin --exit-on-error -d releasevantra_restore_check /tmp/releasevantra.restore.backup
docker compose -p releasevantra exec -T postgres psql -U releasevantra_admin -d releasevantra_restore_check -c "SELECT count(*) FROM users;"
```

Sin --clean ni sobrescritura. Proteger el respaldo: contiene hashes y datos. Se verificó una restauración real en una base con sufijo aleatorio, 26 tablas y los mismos UUID del seed.

## Eliminación total excepcional

Solo con solicitud expresa del propietario y respaldo verificado: `docker compose -p releasevantra down --volumes`. Destruye todos los datos; no forma parte de scripts normales, instalación, pruebas o CI. **No se ejecutó en A3.**
