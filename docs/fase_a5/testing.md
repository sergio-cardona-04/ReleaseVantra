# Pruebas y entorno — A5

PostgreSQL local está en Compose `releasevantra`, `127.0.0.1:55432`; se conservan volumen y datos de desarrollo. A5 no necesita otros servicios, GitHub, AWS ni claves externas. La configuración app/auth de A4 sigue vigente.

## Preparar y verificar

En un entorno nuevo: `npm ci`, `npm run db:init`, `npm run db:up`, `npm run db:prepare`, `npm run db:migrate`, `npm run db:seed`. Si ya hay .env/base/seed, no reinicializar ni reemplazar credenciales o datos; aplicar solo migraciones pendientes. Consultar [operación Compose A3](../fase_a3/local-environment.md) y [conexiones A4](../fase_a4/local-environment.md). No usar down -v ni reset/db push.

Desde raíz, secuencialmente:

```bash
npm run check
npm run db:test
npm run test:auth
npm run test:business
npm run test:e2e -- --workers=2
npm run db:migration:status
git diff --check
```

check incluye formato, ESLint, TypeScript, unitarias/HTTP básicas y compilación shared/API/web. Las suites de base generan el mismo cliente Prisma: no ejecutarlas simultáneamente. Una colisión inicial de generación se resolvió secuenciándolas, sin borrar bases o reducir aserciones. No compilar/reemplazar dist durante E2E. El runner no reutiliza servidores ajenos en 3000/5173.

## Aislamiento de fixtures

`test-persistence.ts` admite persistence/auth/business/e2e. Crea una base UUID nueva `releasevantra_test_<32hex>`, aplica las seis migraciones desde cero y pasa conexiones separadas admin/app/auth/permission_test. Las suites verifican nombre, host loopback y URL coincidente antes de crear fixtures. Solo el proceso creador elimina su base temporal comprobando nombre/propietario al terminar; nunca releasevantra, shadow o volúmenes.

Los fixtures sintéticos de repositorios, versiones, solicitudes y ejecuciones solo se insertan allí. Demuestran FK, permisos y reglas sin afirmar verificación GitHub. El seed se ejecuta dos veces para comprobar idempotencia. La suite empresarial usa Supertest contra Express real, cookies, Origin, CSRF, Prisma y PostgreSQL, no mocks de persistencia.

## Cobertura A5

84 pruebas parametrizadas: listados/detalles, roles y datos personales, últimos administradores, revocación efectiva, reactivación/cuotas, conservación de otras membresías, estados/privilegios SQL; planes y beneficios canónicos, upgrades/downgrades/suspensión/historial; proyectos/ambientes, responsables, paginación y filtros; versiones con repositorio válido, SHA/etiqueta/ref, PENDING e historial; incidentes manuales/vinculados, asignación/severidad/resolución/cierre; aislamiento y validaciones HTTP.

La revisión de auditoría agrega once casos empresariales: PATCH idénticos y cambios reales para los cuatro recursos, repetición después del cambio, NULL/false, normalización de texto y UUID, metadata sin valores libres, actor/empresa y estado PENDING; rollback empresarial forzado después de insertar el evento para cada recurso; conflicto de slug sin cambios confirmados; restricciones históricas ante PATCH idénticos; e idempotencia/trazabilidad del PATCH de rol. Se comparan todas las columnas, incluido updated_at, y los eventos completos antes y después. Los listados reales comprueban el conjunto exacto de campos autorizados y el rechazo de invitaciones para AUDITOR.

Quince pruebas adicionales de contrato en `tests/business/memberships.test.ts`, ejecutadas mediante `npm test`/`check`, validan los dos listados paginados y rechazan campos extra, tipos/enums/fechas inválidos y estructuras cruzadas de miembros/invitaciones. Las respuestas internas inválidas producen un 500 genérico sin valores del broker. La suite unitaria/HTTP suma 37 casos.

Carreras verificadas: dos revocaciones o degradaciones de administradores; dos cambios de plan; downgrade frente a proyecto o invitación; reactivar miembro frente a invitar; dos altas de proyecto por la última plaza; reservar dos veces la misma ejecución; dos ejecuciones por el último cupo; consumo/liberación repetidos. También mes UTC, liquidación del periodo original y rechazo de liberación UNKNOWN o sin evidencia de fallo previo a ejecución.

La suite preserva las 49 pruebas A3 y las 44 A4. Solo se actualiza el número de migraciones de A3 y la aserción A4 que esperaba que /projects aún no existiera: ahora valida 422 con cuerpo vacío, conservando logout por GET y ausencia de recuperación/A6. No se eliminan pruebas ni se debilitan restricciones para obtener verde. Las 44 E2E existentes siguen cubriendo A2 y la autenticación real A4; no se crean páginas empresariales anticipadas de A10 para aumentar el conteo.

Resultados y verificación de datos locales en el [informe final](a5-report.md). Un check local no acredita CI remoto ni despliegue productivo.

## CI

El workflow conserva Node 24 y 26, instalación reproducible, check, PostgreSQL local, db:test, test:auth y E2E. Añade test:business después de autenticación y antes de Playwright. No requiere credenciales externas; el cierre del runner conserva volúmenes. La modificación local debe publicarse con autorización antes de que GitHub Actions pueda evaluarla. No se hace commit, push, merge ni workflow_dispatch sobre una versión vieja para presentarla como validación A5.
