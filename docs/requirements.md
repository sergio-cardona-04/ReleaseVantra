# Referencias y alcance de ReleaseVantra

## Documentación revisada

| Fuente entregada                                                                                       | Contenido utilizado                                                                                                                         |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Texto pegado “RELEASEVANTRA — PROMPT 01”                                                               | Autorización de trabajo limitada a A1, stack, aceptación e informe                                                                          |
| `plan para release vantra.pdf` (43 páginas)                                                            | Reglas RN-01–RN-34 y RSUB, organizaciones y políticas, stack, modelo lógico v1.1, seguridad y persistencia                                  |
| `PRACTICA - 3 Implementación de un SaaS seguro y un 41ef2c079be080b49c79e45de1abd492.pdf` (22 páginas) | Exportación del plan: fases A1–A11, B1–B10 y relación con P01–P11                                                                           |
| `Práctica  SaaS seguro y una aplicación PaaS en AWS .pdf` (9 páginas)                                  | Documento original del profesor, arquitectura requerida, tres roles docentes, seguridad, pruebas P01–P11, segunda aplicación PaaS y rúbrica |

Los PDF se analizaron como referencias del proyecto. Sus actividades globales no amplían el alcance A1 autorizado. No se copiaron documentos ni datos de cuentas al repositorio. No se proporcionó una especificación visual independiente; esa ausencia no bloquea la pantalla introductoria y se deberá resolver en A2.

La revisión no encontró impedimentos para A1. El plan especifica cinco roles y el docente evalúa administrador, capturista y lector: se documenta la equivalencia funcional **ADMIN → administrador**, **DEVELOPER → capturista**, **AUDITOR → lector**. APPROVER y OPERATOR separan funciones adicionales del dominio. A1 documentó esta equivalencia; A4 incorpora roles y pruebas locales de autorización. La revisión integral y evidencias desplegadas quedan para A11 y tarea B. Las variantes de nombres “Astrea/Astera” y “FaroWare System/Systems” se normalizan al nombre explícito del prompt: **Astera Digital** y **FaroWare Systems**; no afectan código o datos en A1.

El `/health` exigido por el profesor para la segunda aplicación pertenece al proyecto PaaS. Aquí se implementa `/api/health`, según el alcance SaaS A1. No hay conflicto entre rutas de aplicaciones distintas.

## Actualización A3

El usuario entregó nuevamente el plan completo de 43 páginas el 2026-11-29. Se extrajo el modelo v1.1 para implementar únicamente A3: PostgreSQL, Prisma, restricciones, roles/RLS, seed y pruebas. Sus instrucciones globales se tratan como referencia y no autorizan adelantar autenticación, GitHub, workers, AWS ni PaaS. El profesor no se reinterpreta ni se reemplaza; se conserva la revisión histórica A1. Fuente y decisiones en el [modelo A3](fase_a3/relational-model.md), resultados y límites en el [informe A3](fase_a3/a3-report.md).

## Actualización A4

A3 quedó fusionada en main y A4 se desarrolla en feat/005-fase-a4 desde ese merge. Identidad real: registro completo atómico, sesiones opacas, cookies/CSRF, RBAC y organizaciones por membresía, invitaciones con cuota básica de usuarios y aislamiento HTTP + RLS. Se conserva el modelo de 26 tablas y las cuatro migraciones históricas; una quinta añade broker SQL y privilegios mínimos. Acceso y cuenta están conectados; dashboard y módulos empresariales siguen con mocks. No hay correo de recuperación/verificación, A5, GitHub operativo, workers ni AWS. Consultar [informe A4](fase_a4/a4-report.md) y [seguridad](fase_a4/architecture-security.md).

## Actualización A5

A4 está integrada en main mediante PR #3. A5 se desarrolla en feat/006-fase-a5 sobre 7befd06, con API real para miembros, suscripciones, cuotas, proyectos/ambientes, versiones e incidentes, seis migraciones y garantías de RBAC/RLS y concurrencia. Versiones requieren repositorio legítimo y permanecen PENDING hasta la futura verificación GitHub. La API empresarial existe; el dashboard conserva mocks hasta A10. Se interpreta el plan v1.1 solo para A5 y se aplica la política de downgrade conservadora del prompt específico. Consultar [informe A5](fase_a5/a5-report.md), [API](fase_a5/api.md) y [seguridad](fase_a5/architecture-security.md). No se desarrollan solicitudes/aprobaciones A6, GitHub A7/A8, publicación DynamoDB A9 ni AWS.

## Actualización A6

A5 auditada 53e59a4 está integrada y publicada en main mediante 4b16357, con CI success en Node 24 y 26 ([ejecución](https://github.com/sergio-cardona-04/ReleaseVantra/actions/runs/46562298991)). A6 está publicada en feat/007-fase-a6, commit 6e37c30, con CI remoto pendiente y corrección de coherencia local: políticas, envío idempotente, folios, snapshot, decisiones, cancelación y Outbox atómico, con séptima migración incremental. El PDF original no está disponible entre los adjuntos actuales; las decisiones conservadoras y fuentes del repositorio se identifican en [seguridad A6](fase_a6/architecture-security.md), sin atribuir nuevas reglas al profesor. Se mantiene VERIFIED como condición de envío; los flujos completos usan fixtures temporales hasta contar con recursos legítimos A7. Sin interfaz A10, GitHub real, ejecución A8, workers A9 ni AWS. [Informe](fase_a6/a6-report.md) y [contratos](fase_a6/api.md).

## Requisitos funcionales y no funcionales

Actualización A2: identidad visual, landing, navegación y pantallas representativas se implementaron como prototipo, con datos ficticios en el cliente. El registro, los roles y los planes solo tienen comportamiento visual; no se adelantaron sus servicios. Consulta [la implementación A2](fase_a2/implementation.md) y [su informe de validación](fase_a2/a2-report.md).

Implementados en A1: web introductoria, consulta de salud de API, contrato compartido, configuración local, errores básicos, cierre ordenado, herramientas de calidad, CI y documentación reproducible.

Planificados: identidad/membresías, aislamiento multiempresa, cinco roles, gestión de proyectos/versiones, solicitudes/aprobaciones, ejecución GitHub real, suscripciones simuladas, cuotas, incidentes, auditoría y Release Intelligence. A3 implementó esquema/aislamiento SQL, A4 identidad y administración inicial de organizaciones y A5 los servicios empresariales REST. Los módulos empresariales del dashboard conservan mocks hasta A10.

A3 acredita integridad y aislamiento local SQL, privilegios separados y respaldo/restauración. A4 añade identidad y A5 autorización empresarial, cuotas y Outbox transaccional; HTTPS público, solicitudes/pipelines y trazabilidad distribuida siguen pendientes. No se presume certificación de producción ni evidencias AWS.

## Fases y responsabilidades

| Fase                        | Responsabilidad y estado                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| A2                          | Completada: UX/UI, navegación y prototipo con mocks                                                     |
| A3                          | Completada: PostgreSQL/Prisma, modelo, RLS, seed, pruebas y diseño DynamoDB                             |
| A4                          | Completada: autenticación, sesiones, organizaciones, invitaciones y RBAC local                          |
| A5                          | Integrada en main y CI Node 24/26 aprobado: miembros, planes, cuotas, proyectos, versiones e incidentes |
| A6                          | Implementada localmente: políticas, solicitudes, aprobaciones, snapshots y concurrencia                 |
| A7                          | GitHub App, permisos e instalaciones/repositorios reales                                                |
| A8                          | Dispatch, webhooks, sincronización y conciliación                                                       |
| A9                          | Outbox, worker y auditoría DynamoDB                                                                     |
| A10                         | Frontend empresarial conectado con la API                                                               |
| A11                         | Calidad funcional, seguridad y preparación del despliegue                                               |
| B1–B10                      | Evaluación económica, AWS, seguridad de infraestructura, publicación y evidencias                       |
| Proyecto PaaS independiente | Elastic Beanstalk y ciclo v1 → v2 → v1                                                                  |

## Trazabilidad docente planificada

| Prueba                                   | Fases responsables; certificación desplegada pendiente |
| ---------------------------------------- | ------------------------------------------------------ |
| P01: escritura válida y evento           | A5, A9, B4, B8                                         |
| P02: lector consulta, escritura 403      | A4, A11, B10                                           |
| P03: rechazo entre organizaciones        | A4, A11, B10                                           |
| P04: sesión ausente/entrada inválida     | A4, A11, B10                                           |
| P05: CloudFront HTTPS y S3 privado       | B5, B7                                                 |
| P06: TLS y origen PostgreSQL             | B2, B3                                                 |
| P07: GRANT/REVOKE y cuenta limitada      | B3, B10                                                |
| P08: permiso DynamoDB permitido/denegado | B4, B10                                                |
| P09: Elastic Beanstalk v1/v2/v1          | Proyecto PaaS independiente                            |
| P10: registros web y CloudTrail          | B9, B10                                                |
| P11: restauración de muestra             | B9, B10                                                |

La investigación aplicada, fichas REST/SOAP/webhooks, MAC/DAC/RBAC, medición de disponibilidad y evidencias de seguridad se completarán junto con los controles y la revisión docente. A1 no acredita P01–P11 ni el SaaS completo.
