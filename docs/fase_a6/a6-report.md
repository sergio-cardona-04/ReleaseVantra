# Informe técnico — Fase A6

Fecha local: 2026-11-30. Rama `feat/007-fase-a6`. Backend de solicitudes/aprobaciones implementado y pendiente de revisión; no se realiza ejecución de despliegues.

## 1. Git y condición previa

A5 auditada en 53e59a449373af3c34ace6e64cfd8b67112b9ad4 se fusionó localmente en main mediante 4b1635756dcdff6a5f01a38ef0f1c3e8a2d3b21f. El usuario autorizó publicar ese main. Push realizado sin force; [CI remoto 46562298991](https://github.com/sergio-cardona-04/ReleaseVantra/actions/runs/46562298991) terminó con **Verificar Node 24: success** y **Verificar Node 26: success**. Solo entonces se creó feat/007-fase-a6 desde origin/main. Se conserva feat/007-fase-6a; no se eliminaron ni renombraron ramas.

A6 ya está publicada en GitHub en la rama `feat/007-fase-a6`, commit `6e37c30ae4b436326bb06007dd6445492b7dbffb`, confirmado mediante git ls-remote. HEAD conserva ese commit; main sigue en 4b16357. El CI remoto de A6 está pendiente y la validación remota anterior acredita solamente A5/main. La corrección de coherencia de políticas de esta revisión permanece local, sin commits ni pushes adicionales y sin merge a main.

## 2. Funcionalidades y arquitectura

Quince rutas nuevas sobre businessRouter; tres módulos separados: approval-policies, deployment-requests y approvals. HTTP valida con Zod y delega; servicios reutilizan BusinessTransactions, authorize_business, withOrganization, capacidades, errores HTTP y event A5. No hay cliente administrativo en HTTP ni aislamiento/auth paralelos. [Arquitectura y seguridad](architecture-security.md), [contratos REST completos](api.md).

Políticas: consulta/listado/condiciones por ambiente, creación ADMIN, edición de ajustes, activar/desactivar e idempotencia semántica. Índice único parcial garantiza una activa por ambiente; un conflicto no reemplaza ni desactiva otra silenciosamente. Configuración ajena/inactiva/ausente nunca concede aprobación. Identidad, ambiente, empresa y autor permanecen inmutables; cambios afectan solicitudes futuras.

Solicitudes: DEVELOPER envía con proyecto/ambiente activos, versión VERIFIED, repositorio/instalación activos, workflow activo/autorizado/dispatch compatible y permiso habilitado coherente. SHA/ref, actor, fechas, folio y snapshot provienen del servidor. Recursos de otra empresa/proyecto se rechazan. Versiones PENDING/INVALID no se convierten ni se aprueban por formato. No se agregan recursos GitHub ficticios a desarrollo. [Políticas, solicitudes y dependencias](policies-requests.md).

## 3. Folios, idempotencia y snapshot

Folios independientes por organización con MAX+1 bajo bloqueo SQL exclusivo de organización compartido con A4/A5 y unicidad organización/folio. Un rollback no consume folio. No hay contador en memoria ni promesa de numeración sin huecos ante intervenciones administrativas. El rango Int tiene validación controlada.

idempotencyKey UUID obligatorio al enviar, persistido por organización/membresía. Reintento idéntico normalizado retorna el recurso existente con 201 sin folio/evento nuevo; contenido distinto da 409. Las columnas históricas inmutables ligan clave y contenido sin almacenar hashes. Otros actores/empresas pueden usar el mismo UUID. Autorización y suscripción se revalidan también al reintentar.

required_approvals_snapshot y policy_snapshot schemaVersion=1 congelan requisito, política/fecha de configuración, autoaprobación prohibida, operador, parámetros de riesgo, permiso y verificación. Las columnas existentes congelan recursos, commit/ref, solicitante, folio y envío. Se conserva protect_request_snapshot A3 y se añade protección de título, justificación, clave y created_at. Una solicitud enviada bajo dos votos conserva dos cuando la política cambia a tres.

## 4. Máquina de estados y algoritmo

PENDING_APPROVAL puede pasar a APPROVED, REJECTED o CANCELLED. Los tres resultados son terminales A6. decided_at se establece al decidir y no se reescribe. Las solicitudes inician pendientes; una política explícita de cero y sin condiciones de riesgo puede aprobar dentro de la misma transacción tras validar los recursos. Cero con riesgo obligatorio se rechaza al configurar/activar la política y al validar una histórica en el envío. Se conserva cero sin riesgo porque el CHECK aprobado lo permite y el seed DEVELOPMENT lo usa. La ausencia de política nunca significa cero.

Solo APPROVER activo decide solicitudes ajenas. El servicio bloquea solicitud, comprueba solicitante y voto previo, exige pendiente y snapshot compatible, cuenta votos APPROVED, valida riesgo si completará el requisito, inserta decisión y Outbox, actualiza el resultado y confirma todo junto. Una primera aprobación no finaliza un requisito de dos. Un rechazo con comentario suficiente finaliza REJECTED y conserva decisiones anteriores.

Se mantienen check_approval_identity y protect_approval_history A3 sin cambios. Cambiar al solicitante de DEVELOPER a APPROVER no permite autoaprobar ni autorrechazar. Unicidad solicitud/membresía y bloqueo evitan votos dobles. Reintento con idénticos decisión/comentario devuelve el mismo voto y estado actual sin eventos; uno contradictorio da 409. No hay edición/borrado de votos ni decisiones nuevas en terminales.

Cancelación: únicamente solicitante con capacidad vigente y solicitud pendiente. Outbox conserva actor, recurso, fecha, estados y motivo de enum SUPERSEDED/INCORRECT_REQUEST/NO_LONGER_NEEDED; no se añaden columnas por conveniencia ni se copia texto sensible. ADMIN no hereda cancelación.

## 5. Concurrencia y garantías SQL

Orden: sesión/actividad A4 → organización FOR UPDATE → membresía vigente → versión al enviar o solicitud al decidir/cancelar. La lectura/edición de política comparte el bloqueo organizacional. Sin mutex Node, sin bloqueo de dos empresas. SQL de nuevas decisiones vuelve a bloquear la solicitud y valida pendiente, membresía APPROVER ACTIVE, fecha y rechazo justificado.

Probados: dos aprobadores distintos, doble clic, aprobación/rechazo, cancelación/aprobación final, política/envío, revocación/decisión, folios paralelos y reintentos simultáneos. Un solo terminal gana; el perdedor recibe 409 y no inserta evidencia contradictoria. Se probaron rollbacks tras insertar Outbox para política, solicitud, voto final y cancelación. [Algoritmo y carreras](approvals-concurrency.md).

Migración incremental 202611300007_approval_engine: columna idempotency_key nullable, índices de idempotencia/única política activa, revocación de DELETE ordinario para solicitudes/políticas y guards de identidad, decisión y estado. No añade tablas/FK, no reescribe filas y conserva las seis migraciones anteriores. Desarrollo no tenía políticas activas duplicadas; en otra base, una ambigüedad hace fallar el índice sin corregir silenciosamente datos.

PostgreSQL sigue con 26 tablas, 65 FK y 23 tablas FORCE RLS. Se conservan app/auth/owner NOLOGIN/migrator/admin, sin BYPASSRLS ni credenciales administrativas HTTP. El guard impide terminales con votos insuficientes/rechazo contradictorio y no permite reabrirlos. Se aplicó únicamente la séptima migración en desarrollo; migration:status confirmó esquema actualizado.

## 6. Roles, Outbox y datos sensibles

ADMIN administra políticas y consulta; DEVELOPER crea/consulta sus solicitudes y cancela sus pendientes; APPROVER decide; OPERATOR consulta APPROVED; AUDITOR solo consulta. Las capacidades previas A5 permanecen. Revocaciones/suspensión/plan se comprueban transaccionalmente. Lectura histórica conserva permisos y RLS. No se aceptan organización, solicitante, votos de terceros o estados autoritativos del navegador.

Todos los eventos se insertan PENDING con actor/empresa/recurso reales en la transacción. Eventos: approval_policy.create/edit/activate/deactivate, deployment_request.submit/approve/reject/cancel y approval.approve/reject. Estados anteriores/nuevos y referencias correlacionadas se registran donde corresponden. No se copian títulos, justificaciones, comentarios, cuerpos HTTP, hashes, tokens, cookies, contraseñas o secretos. Reintentos no duplican eventos. No hay publicación DynamoDB ni worker. [Payloads](outbox.md).

## 7. Pruebas reales locales de la implementación inicial

Node 26.10.0, npm 11.19.1 y PostgreSQL 17.12. Bases UUID temporales independientes y conexiones autorizadas específicas; las siete migraciones se prueban desde cero. Seed repetido únicamente en bases temporales. No se ejecutan generadores Prisma simultáneos.

| Verificación                | Resultado                                                                       |
| --------------------------- | ------------------------------------------------------------------------------- |
| npm run check               | Aprobado: formato, ESLint, TypeScript, 37 unitarias/HTTP y build shared/API/web |
| npm run db:test             | 49/49 aprobadas                                                                 |
| npm run test:auth           | 44/44 aprobadas                                                                 |
| npm run test:business       | 84/84 aprobadas                                                                 |
| npm run test:approvals      | 87/87 aprobadas, incluidos concurrencia, RLS y rollback del voto final          |
| npm run db:migrate          | Séptima migración aplicada en desarrollo sin cambios de filas                   |
| npm run db:migration:status | Siete migraciones, esquema actualizado                                          |

La primera invocación A6 falló en beforeAll porque la base temporal no tenía catálogo de planes; no llegó a ejecutar los 87 casos. Se corrigió la preparación para usar el seed idempotente existente dos veces en esa base temporal y la suite completa pasó. Luego se reforzó el rollback para comprobar el voto que finaliza la solicitud y se ejecutó otra vez: 87/87. No se cambiaron validaciones productivas para resolver el fixture ni se redujeron aserciones.

Regresión: se conservaron todas las pruebas A1–A5. A3 solo cambia el conteo seis→siete migraciones; A4 sustituye el 404 obsoleto de deployment-requests por 403 al ADMIN que no tiene request.create. Se mantienen logout por GET, recuperación ausente y el resto de seguridad. Frontend y pruebas E2E existentes no se modifican. [Comandos y cobertura](testing.md).

E2E: el comando estándar `npm run test:e2e -- --workers=2` falló antes de ejecutar casos porque un túnel SSH del usuario ocupaba el puerto 3000 (EADDRINUSE). Se conservó intacto. Se creó exclusivamente una configuración local ignorada `.local/playwright.a6.config.ts` que hereda la configuración existente y utiliza API 3001/proxy 5173, manteniendo los mismos 44 tests y sin cambios en frontend ni pruebas. `npm run test:e2e -- --workers=2 --config=.local/playwright.a6.config.ts` aprobó **44/44**, en 1,3 minutos.

Resultado final: **345 pruebas aprobadas** = 37 unitarias/HTTP + 49 persistencia + 44 autenticación + 84 negocio A5 + 87 A6 + 44 E2E. Formato global y git diff --check aprobados. No se presentan los intentos iniciales fallidos como éxitos ni las pruebas locales como CI remoto A6.

Datos: snapshots de solo lectura sobre las 26 tablas públicas de desarrollo conservaron **55 filas** y el SHA-256 agregado `9c3172e79ad45d99a1b677d40bb25b4ac0e9d826f6773abee1bce4b8e269cf86` antes y después de la implementación/migración. El cambio de esquema no modificó datos empresariales. Todas las bases temporales creadas por los runners se eliminaron al terminar; desarrollo, credenciales y volumen permanecen. No se añadieron instalaciones, workflows, solicitudes ni evaluaciones ficticias a desarrollo. Docker/PostgreSQL y el túnel SSH quedan activos.

## 8. Limitaciones, fuentes y preparación para A7

El PDF original no está disponible entre los adjuntos actuales. No se inventan reglas del profesor: decisiones conservadoras y lo sustentado por esquema/seed/capacidades A3–A5 se distinguen en [seguridad](architecture-security.md). Rechazo terminal, alcance de lectura DEVELOPER/OPERATOR y cancelación del solicitante son decisiones explícitas. Un snapshot histórico sin contrato A6 se consulta, pero no se decide adivinando requisitos: 409.

No hay GitHub App/OAuth, instalaciones/repositorios/workflows reales, verificación remota, dispatch, webhooks, conciliación, nuevas reservas operativas HTTP, correo, pagos, AWS o dashboard conectado. APPROVED es autorización empresarial, nunca ejecución. requireOperator queda congelado para A8; no se exige un voto OPERATOR inventado en A6.

Riesgo: se capturan parámetros y solo se utiliza evidencia existente e inmutable de la solicitud cuando su contrato/fecha/beneficio/score/acción permiten aprobar. Ausencia o bloqueo impide confirmar el voto final. Los casos de evidencia son fixtures explícitos, sin motor ni puntuaciones ficticias en desarrollo. Revocar permiso bloquea nuevos envíos sin reescribir snapshots; A8 deberá revalidar todo antes de ejecutar.

A7 puede aportar recursos legítimos/verificación remota; A8 deberá revalidar permisos, operador, recursos y cuotas antes de operar; A9 publicará Outbox; A10 conectará pantallas. Nada de ello se afirma implementado aquí. La base A6 está publicada con CI remoto pendiente; esta corrección se entrega para revisión local sin publicación adicional.

## 9. Corrección de coherencia: cero aprobaciones y riesgo obligatorio

Reproducción real sobre la base publicada 6e37c30: una prueba diagnóstica HTTP/PostgreSQL creó una política con requiredApprovals=0, riskThreshold=0 y blockHighRisk=true (201). El envío posterior devolvió 409 «Falta evidencia vigente de evaluación de riesgo.». La prueba comprobó cero solicitudes/evaluaciones y ningún Outbox adicional confirmado tras el rollback. Comando: `npm run test:approvals -- -t 'reproducción:'`; resultado 1/1 diagnóstica aprobada y 87 casos no seleccionados. Se confirmó la incoherencia sin aprobar de forma insegura ni introducir datos en desarrollo. La diagnóstica se sustituyó por regresiones de comportamiento corregido; las 87 pruebas originales se conservan.

La regla compartida requireCoherentApprovalPolicy rechaza con 409 CONFLICT «Las políticas con cero aprobaciones no pueden exigir evaluación de riesgo.» cuando required_approvals=0 y risk_threshold no es NULL o block_high_risk es true. El umbral cero también exige riesgo. Se aplica dentro de BusinessTransactions al crear (activa o inactiva), al editar el resultado completo persistido+PATCH y al activar, antes del retorno idempotente si ya estaba activa. DeploymentRequestsService valida también la política vigente antes de crear solicitud, snapshot o evento. Las comprobaciones de riesgo y sus garantías anteriores permanecen.

Históricos: se mantienen lectura y desactivación para políticas incoherentes, pero no activación, PATCH que deje la combinación ni uso en nuevos envíos. La reparación es explícita mediante un PATCH atómico: aumentar aprobaciones o limpiar todas las condiciones de riesgo. Las solicitudes/snapshots históricos permanecen intactos. Políticas DEVELOPMENT de cero sin riesgo siguen aprobando con sus eventos submit/approve y sin generar evaluaciones o ejecuciones. Las políticas con una o más aprobaciones pueden conservar riesgo; la aprobación final continúa exigiendo evidencia válida.

No se añaden ni alteran migraciones, schema, restricciones SQL, seeds o datos de desarrollo. No es necesaria una restricción PostgreSQL adicional para esta corrección funcional: se valida en los cuatro puntos empresariales, incluidos históricos que pudieran haberse insertado por SQL, y se conserva la posibilidad de desactivar/reparar sin actualizar filas automáticamente. La compatibilidad se verificó con una consulta de solo lectura: cero políticas incoherentes en desarrollo. Continúan siete migraciones, 26 tablas y 55 filas; no se ejecutó db:migrate, db:seed ni una reparación sobre desarrollo.

Cobertura añadida: 38 regresiones de integración, total 125 A6. Veinte combinaciones de creación activa/inactiva, nueve PATCH y nueve casos históricos verifican aceptación/rechazo, umbral 0, estado combinado, activación repetida, desactivación, reparación, idempotencia, filas/updated_at y eventos sin cambios ante rechazo, PENDING en cambios confirmados y snapshots anteriores intactos. No cambian RBAC, RLS, orden de bloqueos, lógica de decisiones ni Outbox.

Resultados reales de la corrección (Node 26.10.0/npm 11.19.1/PostgreSQL 17.12, sin atribuir estos resultados a CI remoto):

| Comando                  | Resultado de esta revisión                                               |
| ------------------------ | ------------------------------------------------------------------------ |
| `npm run check`          | Aprobado: formato, ESLint, TypeScript, 37 pruebas y build shared/API/web |
| `npm run db:test`        | 49/49 aprobadas                                                          |
| `npm run test:auth`      | 44/44 aprobadas                                                          |
| `npm run test:business`  | 84/84 aprobadas                                                          |
| `npm run test:approvals` | 125/125 aprobadas (87 existentes + 38 nuevas)                            |

Las suites se ejecutaron secuencialmente y aplicaron las siete migraciones exclusivamente en sus bases temporales. Las suites de regresión A1–A5 y el frontend no se modificaron para obtener estos resultados.

E2E de esta revisión: `npm run test:e2e -- --workers=2 --config=.local/playwright.a6.config.ts`, **44/44 aprobadas** en Chromium, 1,4 minutos. Se reutilizó la configuración local ignorada de API 3001/proxy 5173 para conservar el túnel SSH del usuario en 3000; no se modificaron los tests ni la configuración E2E versionada.

Total final de la corrección: **383 pruebas aprobadas** = 37 unitarias/HTTP + 49 persistencia + 44 autenticación + 84 negocio A5 + 125 A6 + 44 E2E. git diff --check y formato aprobados. El resultado diagnóstico anterior no se suma al total de regresión. No se ejecutó ni se acredita CI remoto para estos cambios locales.

Verificación final de desarrollo: mismas 26 tablas, 55 filas y SHA-256 `9c3172e79ad45d99a1b677d40bb25b4ac0e9d826f6773abee1bce4b8e269cf86`; cero políticas incoherentes tanto antes como después. No quedaron bases temporales releasevantra_test_*. Las siete migraciones, seeds, schema Prisma, frontend, contratos compartidos, workflow y suites históricas conservan su contenido respecto de 6e37c30. HEAD sigue en 6e37c30; esta corrección no tiene commit, push ni merge adicionales.
