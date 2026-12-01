# Pruebas y operación local — A6

## Entorno y comandos

Node 26.10.0/npm 11.19.1 local, PostgreSQL 17.12 en Compose releasevantra, puerto loopback 55432. Conservar .env, credenciales, datos y volumen existentes. No ejecutar db:init/seed de nuevo para forzar casos. En una instalación nueva se conserva la preparación A3/A4 documentada; en una existente se aplica únicamente la migración incremental mediante db:migrate.

Ejecutar desde raíz, secuencialmente:

```bash
npm run check
npm run db:test
npm run test:auth
npm run test:business
npm run test:approvals
npm run test:e2e -- --workers=2
npm run db:migration:status
git diff --check
```

No ejecutar suites de generación Prisma simultáneamente ni reconstruir dist durante E2E. Los servidores 3000/5173 deben estar disponibles; Playwright no reutiliza procesos ajenos. No hay reset, db push, down --volumes ni borrado de datos de desarrollo.

En esta sesión, un túnel SSH del usuario ocupaba 3000 y el primer intento E2E no pudo arrancar. Se conservó y se usó una configuración local ignorada `.local/playwright.a6.config.ts`, heredando los mismos tests y cambiando únicamente API/proxy a 3001. Comando real aprobado: `npm run test:e2e -- --workers=2 --config=.local/playwright.a6.config.ts` (44/44). Esa configuración es auxiliar de esta máquina; en un checkout limpio, usar el comando estándar con los puertos libres. El frontend y los tests E2E versionados se mantienen intactos.

test-persistence.ts agrega modo approvals con vitest.approvals.config.ts. El runner crea una base UUID releasevantra_test_<32hex>, aplica las siete migraciones y pasa conexiones de app/auth/admin/permission_test específicas de esa base. La suite comprueba nombre, host y URLs antes de crear fixtures. Solo el proceso creador elimina su base comprobando nombre/propietario. El seed se ejecuta dos veces en esa base para probar idempotencia y preparar planes.

## Cobertura A6

125 casos HTTP/PostgreSQL reales, sin mocks de persistencia: políticas y roles, validación numérica/campos/identidad, única activa y activación, ausencia/inactividad, envío y datos canónicos, estados y relaciones GitHub, VERIFIED, permiso y ref, autoridad falsa, idempotencia y folios concurrentes, aislamiento por empresa/actor, votos, rechazo/comentarios, cambio de rol y autoaprobación, cancelación, terminales y snapshots.

La corrección de coherencia agrega 38 casos: 20 combinaciones de creación activa/inactiva (cero/uno, sin riesgo/umbral 0/umbral positivo/bloqueo/ambos), nueve PATCH con validación del estado completo y ocho políticas históricas activas/inactivas más una reparación que conserva cero limpiando ambas condiciones. Se verifican 409 explícitos, filas/updated_at/Outbox sin cambios ante rechazo, activación repetida de una histórica inválida, desactivación y reparación autorizadas, bloqueo de envío antes de persistir y snapshots históricos intactos. El comportamiento DEVELOPMENT de cero sin riesgo se conserva.

Concurrencia: dos aprobadores, doble clic, aprobación/rechazo, cancelación/aprobación final, actualización de política/envío, revocación/decisión, múltiples folios y reintentos simultáneos. Riesgo: ausencia, evidencia de fixture permitida/bloqueante y beneficio Enterprise. SQL: campos históricos inmutables, permisos mínimos, RLS, decisiones terminales y preservación de identidad. Rollback: políticas, envío, voto final y cancelación, después de observar Outbox en la transacción.

Los repositorios, instalaciones, workflows, versiones VERIFIED y evaluaciones de riesgo son sintéticos y exclusivamente temporales. Ningún fixture acredita GitHub o riesgo real. Las relaciones y CHECK/FK/triggers se respetan; no se agregan fixtures a desarrollo para permitir el flujo.

## Regresión y CI

Se mantienen todas las pruebas A1–A5. La prueba A3 solo actualiza seis a siete migraciones, conservando conteos de 26 tablas, 65 FK y 23 tablas FORCE RLS. La prueba A4 deja de esperar 404 en deployment-requests y comprueba que ADMIN recibe 403 al intentar crear; logout por GET y recuperación ausente siguen comprobados. No se eliminan ni debilitan pruebas para obtener verde. El frontend y E2E A2 siguen sin cambios.

El workflow conserva Node 24/26 y añade test:approvals después de test:business, antes de Playwright; sin credenciales externas ni costos AWS/GitHub. A5/main tiene ambos trabajos remotos success en [46562298991](https://github.com/sergio-cardona-04/ReleaseVantra/actions/runs/46562298991). Esa evidencia no valida A6: la rama A6 ya está publicada en 6e37c30, pero su CI remoto está pendiente. La corrección actual no se ha publicado ni recibió nuevos commits.

Resultados finales, incidencias y comprobación de datos en el [informe A6](a6-report.md).
