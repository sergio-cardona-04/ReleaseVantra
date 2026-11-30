# Informe de implementación — Fase A3

Fecha: 2026-11-29. Rama elegida por el usuario: `feat/004-fase-a3`; base confirmada `ffcc77a`. El árbol estaba limpio al comenzar: se conservaron los cambios A2 ya confirmados y no se mezcló trabajo pendiente. Sin commits, merges ni pushes en A3.

## 1. Implementación y referencia

Persistencia PostgreSQL local operativa con Prisma, modelo v1.1 completo, migraciones reproducibles, cuentas separadas, RLS, seed idempotente y pruebas contra bases independientes. Se revisaron README, desarrollo, requisitos, arquitectura/informe A1 y acuerdos/informes A2; la arquitectura histórica está en docs/fase_a1/architecture.md.

Fuente del modelo: PDF de 43 páginas «Plan para ReleaseVantra», entregado por el usuario; SHA-256 y páginas en el [diccionario](relational-model.md). Inicialmente faltaba la especificación y se solicitó antes de modelar; el PDF posterior resolvió ese requisito. Se extrajo solo A3. Las tareas globales del documento no autorizan avanzar a otras fases. No se incorpora el PDF completo al repositorio.

## 2. Estructura entregada

```text
compose.yaml
.env.example
scripts/
  init-local-database.mjs
  notify-completion.ps1                 # Actualizado, título/mensaje parametrizables
apps/api/
  prisma.config.ts
  prisma/
    schema.prisma
    seed.ts
    seed-data.ts
    migrations/
      migration_lock.toml
      202611290001_initial_model/migration.sql
      202611290002_tenant_security/migration.sql
      202611290003_protect_evidence/migration.sql
      202611290004_project_integrity/migration.sql
  scripts/
    database-settings.ts
    bootstrap-database.ts
    migrate-database.ts
    test-persistence.ts
  src/infrastructure/database/client.ts
  tests/
    audit-design.test.ts
    persistence/fixtures.ts
    persistence/database.integration.ts
  vitest.persistence.config.ts
docs/fase_a3/
  relational-model.md
  entity-relationship.md
  security.md
  local-environment.md
  dynamodb-design.md
  audit-event.example.json
  a3-report.md
```

También se actualizan README, CHANGELOG, docs/development.md, docs/requirements.md, manifiestos/lockfile, tsconfig API, ignores y CI. Cliente Prisma en src/generated/prisma, configuración real, respaldos y utilidades temporales quedan ignorados; no son archivos fuente que deban publicarse. No hay cambios en apps/web ni tests/e2e.

## 3. Modelo realmente creado

26 tablas de los seis grupos aprobados, 26 enums, 65 FK, 37 CHECK, 115 índices incluyendo los de PK/UNIQUE, y 23 políticas FORCE RLS; conteos consultados en el catálogo PostgreSQL, excluyendo la tabla técnica _prisma_migrations donde corresponde. UUID internos, BIGINT externos, TIMESTAMPTZ(6), centavos INTEGER y JSONB solo para campos previstos.

FK compuestas impiden cruces de organización y, para recursos de solicitudes/versiones, de proyecto. RESTRICT conserva referencias. Índices parciales protegen política vigente y ejecución activa, incluyendo UNKNOWN. Snapshots y evidencia histórica tienen triggers/privilegios explícitos. Diccionario de todas las columnas, enums/FK y [diagrama mantenible](entity-relationship.md) disponibles.

## 4. Prisma

Prisma CLI/client/adapter-pg **7.10.1**, pg **8.23.1** y @node-rs/argon2 **2.2.2**, fijados sin actualizar React, Vite, Express ni TypeScript. Se eligió línea estable, no Prisma 8 RC. Prisma Config separa URL de migración y shadow; cliente ESM generado explícitamente antes de build/typecheck. Acceso normal perezoso con DATABASE_URL, pool acotado, desconexión y helper transaccional RLS; no se importa en health ni se expone al navegador.

Cuatro migraciones SQL versionadas, sin contraseñas, aplicadas con migrate deploy. CHECK, índices parciales, RLS, funciones, triggers y permisos quedan gestionados explícitamente en SQL, sin función experimental partialIndexes. En la entrega original de tres migraciones, `migrate diff` contra schema.prisma terminó con **No difference detected**. La cuarta solo añade funciones/triggers; no se reinicializó la shadow para repetir esa comparación en la revisión de auditoría. Esta comparación no sustituye las pruebas SQL de características no representadas por Prisma.

## 5. Docker

Proyecto único **releasevantra**, solo servicio PostgreSQL **17.12 Bookworm**, versión/digest fijados. Nombres automáticos, red y volumen propios. Loopback **127.0.0.1:55432**, 512 MiB, una CPU, healthcheck y persistencia en releasevantra_postgres_data. El servicio existente en 5432 y otros proyectos Docker se conservaron.

Se comprobó igualdad de datos/UUID antes y después de restart y down/up sin borrar volumen. Respaldo custom pg_dump restaurado con pg_restore en una base temporal: mismas 26 tablas y UUID. Bases temporales creadas para estas verificaciones eliminadas; quedan desarrollo y shadow. No se ejecutó down --volumes.

## 6. Datos iniciales

| Organización     | Plan                 | Usuarios/membresías | Proyectos                                 | Ambientes/políticas |
| ---------------- | -------------------- | ------------------- | ----------------------------------------- | ------------------- |
| Astera Digital   | Business             | 7                   | Atlas Orders API, Mercury Commerce Portal | 6/6                 |
| FaroWare Systems | Team                 | 5                   | Faro Inventory API, Dispatch Tracker      | 4/4                 |
| Total            | 3 planes disponibles | 12/12               | 4                                         | 10/10               |

Team: 0 centavos, 5 usuarios, 2 proyectos, 2 repositorios y 30 ejecuciones/mes. Business: 2900 centavos, 15/8/8/150. Enterprise: 19900 centavos, cuotas NULL, analítica/reportes/riesgo habilitados. Todos los flags se verifican contra el plan.

Cinco roles representados. Astera: Development 0, Staging 1, Production 2 aprobaciones. FaroWare: Development 0, Production 1. Cada proyecto tiene sus ambientes/políticas; require_operator y prevent_self_approval activos. Hashes Argon2id con salts distintos desde secreto local; correos .example. Seed repetido en desarrollo y dos veces por prueba sin duplicar ni cambiar UUID/hashes existentes.

No se sembraron instalaciones, repositorios, workflows, versiones, solicitudes ni ejecuciones GitHub ficticias como verificadas. Los fixtures sintéticos viven exclusivamente en bases de prueba desechables; no consultan GitHub.

## 7. Seguridad

Cuentas admin, migrador, aplicación y prueba de permisos diferenciadas. Aplicación sin SUPERUSER/BYPASSRLS, propiedad de tablas, DDL ni acceso a users/sessions; plans solo lectura. RLS deniega filas sin contexto, limita lecturas/escrituras y se limpia al finalizar la transacción, incluso con rollback. SQL directo rechaza relaciones cruzadas y modificación de snapshots/evidencia. GRANT y REVOKE se comprobaron mediante conexión independiente.

RLS es defensa adicional: A4 validará identidad/membresía antes de elegir contexto. No es protección suficiente frente a SQL arbitrario con credenciales de aplicación. Webhooks sin organización permanecen invisibles y requerirán clasificación confiable futura. Ver [seguridad y límites](security.md).

Los archivos publicables se compararon con los ocho valores secretos locales: sin coincidencias exactas. .env y cliente generado están ignorados. Esto comprueba esos secretos concretos, no certifica que cualquier cambio futuro sea seguro para publicar.

## 8. Verificaciones y resultados

La tabla conserva también verificaciones históricas de la entrega original. En la revisión de auditoría se volvieron a ejecutar persistencia, check, E2E, estado de migraciones y revisión de diff; instalación/auditoría de dependencias, backup/restore y pruebas con servicio detenido corresponden a la entrega original.

| Comando/verificación                                                                                                  | Resultado                                                             |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `npm ci`                                                                                                              | Instalación reproducible; cero vulnerabilidades reportadas            |
| `npm audit`                                                                                                           | Cero vulnerabilidades reportadas                                      |
| `npm run check`                                                                                                       | Formato, ESLint, tipos, pruebas y compilaciones aprobados             |
| `npm test`                                                                                                            | 14 aprobadas: 10 originales HTTP/configuración y 4 de diseño DynamoDB |
| `npm run db:test`                                                                                                     | 49 aprobadas contra PostgreSQL real, base temporal desde cero         |
| `npm run test:e2e -- --workers=2`                                                                                     | 36 aprobadas, sin cambiar frontend ni aserciones                      |
| `npm run db:migration:status`                                                                                         | Cuatro migraciones aplicadas, esquema actualizado                     |
| `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --exit-code` desde apps/api | Entrega original: sin diferencias; no repetida en la revisión         |
| `npm test` con PostgreSQL detenido                                                                                    | Las 14 aprobadas; health independiente                                |
| restart, down/up, backup/restore                                                                                      | Datos/UUID conservados, restauración en base nueva verificada         |
| Catálogo SQL y seed repetido                                                                                          | 26 tablas, 26 enums, 65 FK, 37 CHECK, 23 políticas, seed exacto       |
| `git diff --check`, ignores y comparación de secretos                                                                 | Sin errores de espacios; secretos/configuración local excluidos       |

Resultado final de la revisión: **99 pruebas aprobadas** (14 API/diseño + 49 PostgreSQL + 36 E2E). La entrega original aprobó 86; se añaden 13 regresiones.

Las 49 pruebas PostgreSQL cubren migraciones desde cero, seed idempotente, planes/cuotas estructurales, salts/hash reales, RLS propia/ajena/sin contexto, limpieza del pool tras commit/rollback, DDL y cambio de rol denegados, FK cruzadas por SQL directo, consumo mensual y reservas, CHECK, aprobadores únicos/autoaprobación, intentos/idempotencia/UNKNOWN, referencias históricas, snapshots/versiones/resultados inmutables, webhook confirmado sin organización, rollback Outbox y GRANT/REVOKE.

Fallos encontrados y resueltos: Prisma exige únicos compuestos para relaciones 1:1 con FK compuesta; se añadieron sin modificar la semántica. Su introspección convertía índices parciales en relaciones de una sola fila; se conservan colecciones y SQL explícito. La CLI se resuelve por su export público build/index.js. El enum ambient const de Argon2 no es compatible con verbatimModuleSyntax; se fija el valor Argon2id documentado. npm audit detectó Effect transitivo vulnerable: override acotado a @prisma/config → effect 3.22.5, confirmado con instalación limpia y auditoría. [Aviso y versión corregida](https://github.com/advisories/GHSA-7589-6fvf-x4pw).

La primera E2E con ocho navegadores, mientras corrían verificaciones adicionales, terminó 34/36 por dos timeouts de 30 s; la repetición con dos workers aprobó las 36, sin modificar frontend, aserciones ni timeouts. Hubo un fallo transitorio de migrate status sin diagnóstico útil; la repetición secuencial terminó correctamente. Una comparación de esquema coincidió con la parada intencional de PostgreSQL y dio P1001; al restablecer servicio terminó sin diferencias. No se resolvió ningún fallo borrando datos.

## 9. Compatibilidad A1/A2 y CI

Landing, animaciones, formularios, navegación, mocks y contratos conservados. Health devuelve su contrato original sin importar disponibilidad de PostgreSQL. No hay endpoints nuevos ni conexión de formularios a Prisma. Compilan shared/API/web.

CI amplía la matriz Node 24/26 con el mismo Compose, generación de secretos locales, roles/migraciones, seed y pruebas aisladas; conserva E2E y detiene contenedores sin borrar volumen. Se validó localmente con Node 26; no se afirma ejecución remota ni prueba local de Node 24. No hubo push. Los secretos son efímeros del runner, no credenciales GitHub o AWS requeridas.

## 10. Documentación

[Modelo y diccionario](relational-model.md), [diagrama](entity-relationship.md), [seguridad](security.md), [operación Docker/Prisma, respaldo y restauración](local-environment.md), [DynamoDB](dynamodb-design.md) y ejemplo validado. Documentos A3 exclusivamente en esta carpeta. README, CHANGELOG y guías generales actualizados; A1/A2 históricos conservados.

## 11. Limitaciones y decisiones

DynamoDB especificado y ejemplo validado, sin AWS ni integración operativa. Outbox/jobs tienen tablas/índices, sin workers. No hay registro/login/sesiones HTTP, RBAC empresarial, CRUD, cuotas concurrentes, cambios de plan funcionales, motor de riesgo, GitHub App/webhooks/dispatch real ni PaaS.

Las garantías estructurales no reemplazan autorización o reglas de dominio. Último ADMIN, folio transaccional, reserva concurrente de cuotas, pertenencia de roles, transición administrativa/técnica completa y existencia real de commits se implementarán en sus módulos. El seed administrativo es solo desarrollo; migración a RDS requiere roles y TLS específicos. No se afirma SaaS productivo ni certificación docente/cloud.

## 12. Preparación para A4

Esquema y entorno listos para desarrollar autenticación, organizaciones y RBAC. A4 deberá diseñar acceso mínimo a identidad global/sesiones, verificar membresía antes del contexto transaccional y mantener aislamiento probado. No se inicia A4 ni se conecta A2 automáticamente.

La notificación Windows solicitada utiliza el script parametrizable de finalización. No instala tareas programadas ni cambia configuración del sistema.

## Revisión de auditoría A3: integridad por proyecto

Trabajo sobre `feat/004-fase-a3`, partiendo del árbol limpio en `f9c94b7`. Única migración añadida: `202611290004_project_integrity`; las tres aplicadas anteriormente permanecen sin cambios. No cambian tablas, columnas, enums, FK, CHECK ni índices. Los controles son SQL explícito, por lo que schema.prisma no requiere modificaciones.

Hallazgo 1: las FK de incidents comprobaban organización, pero no que el proyecto de la ejecución coincidiera. Un trigger BEFORE INSERT OR UPDATE verifica esa coincidencia mediante pipeline_executions → deployment_requests, permite ejecución NULL y rechaza cruces con SQLSTATE 23514. Los padres ya son inmutables, por lo que no pueden deshacer la coherencia luego.

Hallazgo 2: un repositorio sin versiones podía cambiar project_id dejando permisos workflow/ambiente incoherentes. Se congela su asociación desde la creación, incluso sin hijos, en vez de permitir movimientos condicionados a una consulta que pudiera competir con nuevas dependencias. Mismo project_id y metadatos siguen admitidos. No se traslada, elimina ni reescribe evidencia existente.

Se añadieron 13 regresiones: incidentes manuales/vinculados válidos con admin y aplicación, cruces entre proyectos de la misma organización, cambios de proyecto/ejecución, asociación desde NULL, ejecución de otra empresa; repositorios sin versiones con permisos activos/deshabilitados, sin permisos, metadatos válidos e historial intacto tras rechazar traslado. SAVEPOINT permite comprobar que las asociaciones originales permanecen tras los intentos rechazados.

La revisión administrativa previa dio cero incidentes o permisos inconsistentes; tras aplicar únicamente el incremento, las 26 tablas y sus 55 filas de negocio conservaron exactamente su contenido (comparación de hashes por tabla), y pasaron de tres a cuatro migraciones. No se ejecutó seed, reset, down ni eliminación de datos de desarrollo. Las pruebas solo crean y limpian bases temporales nuevas de cada invocación.

Validación real de esta revisión: `npm run db:test` aprobó 49 pruebas; `npm run check` aprobó formato, ESLint, tipos, 14 pruebas API/diseño y compilaciones; `npm run test:e2e -- --workers=2` aprobó las 36 de Chromium en 1,6 minutos. Total: 99 pruebas, sin fallos en estas ejecuciones. `npm run db:migration:status` confirmó cuatro migraciones y esquema actualizado. `git diff --check` pasó y la comparación contra HEAD confirmó que las tres migraciones anteriores, apps/web y tests/e2e no se modificaron. Sin commits, pushes ni merges.
