# Informe técnico — Fase A5

Fecha local: 2026-11-29. Rama `feat/006-fase-a5`, desde main actualizado `7befd06ed724c58b3029e7d25d2547b866f1e9af`. Trabajo local sin commit, push ni merge. A4 estaba integrada mediante PR #3; no se inicia A6.

Entorno de verificación: Node 26.10.0, npm 11.19.1, PostgreSQL 17.12. Las cinco migraciones originales conservaron sus SHA-256. Comparación de 186 archivos publicables con diez secretos locales conocidos: sin coincidencias exactas; no constituye detección de secretos desconocidos. Frontend, schema Prisma, seed y documentación histórica A1–A4 sin cambios respecto a HEAD.

## 1. Resumen general

API empresarial real de 33 rutas para miembros, suscripciones simuladas, cuotas, proyectos/ambientes, versiones e incidentes. Persistencia PostgreSQL y autorización por sesión A4, capacidades y RLS; reglas transaccionales, Outbox PENDING, validaciones y pruebas HTTP reales. No son rutas vacías ni mocks. La interfaz empresarial A2 conserva su prototipo hasta A10.

## 2. Arquitectura

Módulos separados en `apps/api/src/modules/`: memberships, subscriptions, quotas, projects, versions, incidents. Business contiene rutas, validación común, construcción de servicios y contexto transaccional. Identidad reutiliza IdentityStore, sesiones y middleware extraído sin alterar su comportamiento. Los servicios usan Prisma en la transacción autorizada o RPC administrativas específicas; no se usa un cliente administrativo desde HTTP. Detalles en [arquitectura](architecture-security.md).

## 3. Gestión de miembros

ADMIN gestiona roles, revoca y reactiva; ADMIN/AUDITOR consultan miembros propios con nombre/correo mediante broker acotado. La modificación del último ADMIN activo se bloquea, incluso con dos operaciones concurrentes. Revocar afecta la siguiente solicitud a esa empresa y conserva usuario, sesiones útiles en otras empresas, referencias y fechas. Reactivar exige usuario activo y plaza; no se acepta reinvitación para reactivar. Histórico en Outbox con estado/rol previo y posterior.

## 4. Suscripciones

Catálogo canónico Team US$0 (5/2/2/30), Business US$29 (15/8/8/150), Enterprise US$199 (límites NULL). Cambios simulados con historial inmutable, actor, motivo y fecha; suspensión/reactivación administrativa propia, sin pagos. El downgrade incompatible se rechaza con restricciones específicas, conforme al prompt A5; no elimina ni reduce recursos para ajustarlos. Lecturas y recuperación ADMIN permanecen accesibles durante suspensión. [Reglas](members-subscriptions.md).

## 5. Cuotas

Usuarios ACTIVE + invitaciones PENDING vigentes; proyectos ACTIVE; repositorios no UNLINKED; ejecuciones consumidas + reservadas del mes UTC. Sin constantes duplicadas de límites. Bloqueo PostgreSQL común por organización, compartido con A4. Se consulta estado de consumo y disponibilidad sin crear filas artificiales.

Reservas internas por ejecución existente, idempotentes y concurrentes; consumo exige evidencia de aceptación externa y liberación exige fallo de dispatch sin inicio/run. Se conserva el periodo original y se evita doble consumo/liberación. No existen endpoints de reserva o dispatch ni ejecuciones inventadas en desarrollo. [Diseño](quotas.md).

## 6. Proyectos

Alta, listado/búsqueda/detalle, edición, responsable, ACTIVE/INACTIVE/ARCHIVED y ambientes básicos. Solo ACTIVE cuenta; reactivar comprueba cuota y responsable, ARCHIVED es terminal. No se borran relaciones históricas ni se crean políticas A6 automáticamente. Los responsables inválidos se señalan para reasignar sin reemplazar la referencia anterior. [Recursos](projects-versions-incidents.md).

## 7. Versiones

Registro ADMIN/DEVELOPER con repositorio e instalación propios activos, etiqueta única, SHA completo y ref válida localmente. Siempre PENDING; no se consulta GitHub ni se afirma commit verificado por tener formato correcto. Solo notas editables antes de uso; versiones utilizadas congelan evidencia y metadata. Detalle y referencias a solicitudes existentes paginadas. La base demo espera repositorios reales A7; los casos completos se prueban en bases temporales.

## 8. Incidentes

ADMIN/OPERATOR crea incidentes manuales o vinculados a ejecución del mismo proyecto/empresa. Listado, filtros, detalle técnico, asignación, severidad, edición, investigación, resolución con notas/timestamp y cierre terminal. No hay eliminación ordinaria ni cambio API de referencias técnicas. Se conserva el trigger A3 de integridad de ejecución/proyecto y el contrato SQL de incidentes manuales.

## 9. Autenticación y RBAC

Se conserva registro/login/logout, cookies opacas, CSRF, Origin, caducidad/revocación, organizaciones e invitaciones A4. Se extrae authenticate como middleware reutilizable y amplía capabilities; la matriz completa está documentada por endpoint. La función SQL transaccional vuelve a validar sesión/usuario/membresía/organización y devuelve el rol vigente. La política A5 reserva proyectos a ADMIN, versiones a ADMIN/DEVELOPER e incidentes a ADMIN/OPERATOR; AUDITOR no escribe.

## 10. Multi-tenancy

Organización obtenida de sesión persistida y perfil autenticado; UUID/cuerpos/queries/headers no conceden autoridad. Cada operación normal utiliza withOrganization y FORCE RLS. Recurso de otra empresa devuelve 404; ausencia de sesión 401; rol/contexto inválido 403. Se comprueban Astera/FaroWare y organizaciones temporales con perfiles y membresías independientes.

## 11. PostgreSQL

Nueva migración `202611300006_business_access`, probada desde cero y aplicada en desarrollo. Se conservan las cinco anteriores, 26 tablas/26 enums/65 FK y las 23 tablas FORCE RLS. No hay db push, reset, BYPASSRLS ni sustitución de credenciales.

Broker ampliado con tres RPC administrativas y un helper público de autorización empresarial, con propietario NOLOGIN, search_path explícito y EXECUTE acotado; app sigue sin users/sessions ni UPDATE de memberships/subscriptions. Triggers adicionales protegen usuario de membresía, identidad de ambientes y evidencia histórica. No se debilitan los triggers ni FK anteriores. Las ACL DELETE de A3 siguen disponibles para su regresión SQL; no se expone DELETE REST.

Desarrollo: snapshot criptográfico de las 26 tablas antes y después de migrar, mismos hashes y **55 filas**; cero incidentes/permisos inconsistentes. No se insertan fixtures, repositorios, versiones, sesiones ni ejecuciones en la base de desarrollo. PostgreSQL y volumen Compose conservados.

## 12. Pruebas

| Verificación real local           | Resultado                                                                         |
| --------------------------------- | --------------------------------------------------------------------------------- |
| `npm run check`                   | Aprobado: formato, lint, tipos, 22 pruebas unitarias/HTTP básicas y compilaciones |
| `npm run db:test`                 | 49/49 aprobadas con las seis migraciones desde cero                               |
| `npm run test:auth`               | 44/44 aprobadas con HTTP real A4                                                  |
| `npm run test:business`           | 73/73 aprobadas, HTTP/PostgreSQL, seguridad, integridad y concurrencia            |
| `npm run test:e2e -- --workers=2` | 44/44 aprobadas en Chromium, 1,2 minutos                                          |
| `npm run db:migration:status`     | Seis migraciones aplicadas, esquema actualizado                                   |

**232 pruebas aprobadas**: 22 + 49 + 44 + 73 + 44. Las bases temporales se eliminaron exclusivamente por su proceso creador; desarrollo y volúmenes permanecen. No se añadieron nuevas páginas E2E ni se eliminaron pruebas anteriores. A3 solo actualiza el conteo de migraciones; A4 sustituye la expectativa obsoleta de ausencia de /projects por validación real 422, manteniendo recuperación/A6 ausentes.

Durante implementación se corrigió un alias SQL que colisionaba con un registro PL/pgSQL, dos reglas de lint y controles nuevos demasiado restrictivos frente al contrato SQL A3 de DELETE bajo RLS/incidentes manuales. Una ejecución paralela inicial de generación Prisma colisionó sobre su directorio; se corrigió secuenciando las verificaciones. Los resultados de la tabla corresponden a las ejecuciones posteriores completas, sin rebajar aserciones ni borrar datos para resolver fallos. [Comandos y cobertura](testing.md).

## 13. Concurrencia

Probadas: revocación y degradación simultáneas de administradores; reactivación/invitación por una plaza; dos cambios de plan; downgrade/proyecto e invitación; proyectos por último cupo; reserva duplicada y dos ejecuciones por la última cuota; consumo/liberación repetidos. Todos utilizan bloqueos SQL que funcionan entre réplicas; no locks globales en memoria. Se conserva el orden de A4 y se documenta la adquisición de bloqueos de recursos.

## 14. Compatibilidad

A1 salud/errores/compilación y A2 navegación/animaciones/layout siguen verificados. A3 mantiene integridad, aislamiento, seed y restricciones históricas. A4 mantiene identidad, sesión, organizaciones e invitaciones reales. No se modifican archivos visuales del frontend, React Bits, CSS, documentos históricos A1–A4 ni seeders. No se agregan dependencias o contenedores.

## 15. CI

Workflow Node 24/26 conserva check, persistencia, autenticación y E2E; añade test:business en secuencia. **CI remoto A5 pendiente**: estos cambios no están publicados y no se ha hecho commit/push/merge. El verde remoto de A4 no se presenta como evidencia A5. La validación de esta fase se ejecutó localmente; no se afirma prueba local de Node 24 ni despliegue productivo.

## 16. Limitaciones

Sin interfaz empresarial integral A10, repositorios legítimos/verificación remota A7, solicitudes/aprobaciones A6, dispatch/webhooks/reconciliación A8, worker/publicación DynamoDB A9, pagos, correo transaccional, AWS o PaaS. Outbox solo registra intención PENDING. Las reservas internas necesitan una ejecución legítima y validaciones adicionales de las fases operativas; no las crean ni autorizan por sí mismas.

El bloqueo conservador serializa operaciones por empresa; requiere evaluación de rendimiento antes de producción. La tasa de solicitudes sigue limitada en memoria por proceso como A4. TLS público, gestión de secretos, verificación de correo, protección distribuida y observabilidad de infraestructura siguen pendientes. No se certifica producción a partir de pruebas locales.

## 17. Preparación para A6

Reutilizables: autorización transaccional con sesión/rol vigente, capacidades, contexto RLS, proyectos/ambientes, versiones PENDING y referencias históricas, membresías válidas, consulta de plan/beneficios/cuotas y Outbox atómico. A6 deberá añadir sus propias políticas, snapshots y reglas de aprobación sin sustituir estos controles. La preparación contable para A8 no habilita pipelines. **A5 termina para revisión; no se desarrolla A6.**

Índice: [API](api.md), [arquitectura/seguridad](architecture-security.md), [miembros/suscripciones](members-subscriptions.md), [cuotas](quotas.md), [recursos](projects-versions-incidents.md), [pruebas](testing.md).

## 18. Revisión de auditoría A5 — 2026-11-30

Trabajo exclusivamente local en `feat/006-fase-a5`, con Node 26.10.0 y npm 11.19.1. Esta revisión complementa los resultados históricos anteriores.

### Cambios

- Proyectos, ambientes, versiones e incidentes usan una comparación común de campos editables. Un PATCH idéntico devuelve el recurso actual sin UPDATE, sin alterar updated_at y sin otro evento. Se consideran texto normalizado, NULL/false, campos omitidos y UUID de asignaciones en mayúsculas. Las restricciones empresariales se ejecutan antes de devolver el recurso sin cambios.
- Un PATCH real actualiza solo campos distintos y genera un evento PENDING en la misma transacción. Metadata incluye changedFields y changes con before/after únicamente para asignaciones, activación y severidad. Los valores de textos libres se omiten para no duplicar posibles secretos; nunca se copia el body. Los nombres de eventos, respuestas válidas y restricciones de integridad se conservan. La versión se lee después de bloquear su fila.
- El PATCH de rol ya era idempotente y registraba rol/estado anterior y nuevo. Se conserva su implementación SQL y se agrega regresión explícita.
- MembershipsService.list sustituye registros genéricos por contratos Zod estrictos separados para miembros e invitaciones, con tipos, enums, UUID, correo, fechas y total validado. Rechaza claves extra y estructuras inválidas con error interno genérico sin exponer contenido del broker. ADMIN/AUDITOR conservan sus permisos; invitaciones solo ADMIN.
- Se agregan once casos empresariales y quince de contrato. El rollback se provoca después de insertar y observar el evento PENDING dentro de la transacción, y se compara el recurso y Outbox completos tras el fallo. También se cubren conflicto de unicidad, restricciones históricas ante valores idénticos y claves exactas de las respuestas.

No se requieren cambios SQL: las seis migraciones existentes, schema Prisma, seed, shared y frontend A2 permanecen sin modificaciones. No se implementan A6, DynamoDB ni workers A9. No se hace commit, push ni merge.

### Validación de esta revisión

| Comando                 | Resultado real local                                                             |
| ----------------------- | -------------------------------------------------------------------------------- |
| `npm run check`         | Aprobado: formato, lint, tipos, 37 pruebas unitarias/HTTP y compilación completa |
| `npm run test:business` | 84/84 aprobadas, incluidas las once regresiones nuevas                           |
| `npm run test:auth`     | 44/44 aprobadas                                                                  |
| `npm run db:test`       | 49/49 aprobadas                                                                  |

`npm run test:e2e -- --workers=2`: 44/44 aprobadas en Chromium, 1,3 minutos.

Después de corregir las pruebas de rollback se repitieron ESLint y TypeScript de API con resultado aprobado. Las suites PostgreSQL aplicaron las seis migraciones desde cero y eliminaron únicamente sus bases temporales.

Incidencias reales: el primer intento empresarial no conectó porque Docker Desktop estaba detenido; se inició Docker Desktop y el servicio Compose existente sin recrear datos. En la primera ejecución completa, 80/84 pasaron y cuatro pruebas nuevas esperaban incorrectamente 500 para una excepción genérica que el servicio convierte en 503. Se corrigió la inyección para provocar un conflicto empresarial 409 después de insertar Outbox; la repetición completa aprobó 84/84 sin cambiar el manejo de errores productivo ni reducir las comprobaciones de rollback.

Resultado final: **258 pruebas aprobadas** (37 + 84 + 44 + 49 + 44). Formato de la documentación y `git diff --check` aprobados. Sin cambios en `apps/web`, `apps/api/prisma` ni `packages/shared`; únicamente API/pruebas empresariales A5 y documentación en esta carpeta. CI remoto no ejecutado.

Se tomaron dos snapshots de solo lectura durante la validación sobre las 26 tablas públicas de desarrollo: mismas 55 filas y SHA-256 agregado `9c3172e79ad45d99a1b677d40bb25b4ac0e9d826f6773abee1bce4b8e269cf86`. Al terminar no quedaron bases `releasevantra_test_*`. Desarrollo y volumen conservados; Docker/PostgreSQL quedan activos. No se aplicaron migraciones nuevas ni se eliminaron datos de desarrollo.
