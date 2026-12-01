# Arquitectura y seguridad — A6

## Base verificada y alcance

A5 auditada (`53e59a4`) se integró en main mediante `4b16357`. Se publicó main con autorización explícita. Los trabajos **Verificar Node 24** y **Verificar Node 26** terminaron success en [CI 46562298991](https://github.com/sergio-cardona-04/ReleaseVantra/actions/runs/46562298991), antes de iniciar A6. Se creó `feat/007-fase-a6` desde ese main; se conserva la rama previa `feat/007-fase-6a`. A6 ya está publicada en GitHub en `6e37c30`; su CI remoto permanece pendiente. La corrección de coherencia de políticas es local, sin nuevos commits, pushes ni merge.

## Flujo y módulos

Express → authenticate A4 → requireCapability → CSRF/Origin/rate limit → Zod estricto → servicio → BusinessTransactions → authorize_business → Prisma/RLS/PostgreSQL. La autorización se repite dentro de la transacción y utiliza la sesión y membresía vigentes, nunca UUID o rol enviados por el cliente.

- `approval-policies`: contratos y administración de políticas; comprobación de beneficios de riesgo del plan.
- `deployment-requests`: envío, folios, idempotencia, consultas y cancelación. `request-context` reúne visibilidad, bloqueo, validación de snapshot y evidencia de riesgo.
- `approvals`: decisiones, reintentos, conteo y transición terminal.
- `business`: router existente, construcción de servicios y Outbox A5. Los routers solo validan y delegan.

No hay otro sistema de autenticación, aislamiento ni conexiones administrativas desde HTTP. Las capacidades A5 se conservan y se agregan policy.read/manage, request.read/cancel; request.create y approval.decide ya estaban reservadas para DEVELOPER/APPROVER.

| Rol       | Políticas             | Solicitudes                                      | Decidir           | Cancelar            |
| --------- | --------------------- | ------------------------------------------------ | ----------------- | ------------------- |
| ADMIN     | Consulta y administra | Consulta propias de la empresa                   | No                | No                  |
| DEVELOPER | Consulta condiciones  | Crea y consulta las solicitadas por su membresía | No                | Solo sus pendientes |
| APPROVER  | Consulta              | Consulta empresa                                 | Ajenas pendientes | No                  |
| OPERATOR  | Consulta              | Solo APPROVED                                    | No                | No                  |
| AUDITOR   | Consulta              | Consulta empresa y decisiones                    | No                | No                  |

Revocación de membresía/organización bloquea acceso. Suscripción suspendida bloquea nuevas escrituras y decisiones; se conservan lecturas autorizadas. No hay administración global por pertenecer a ADMIN. Las consultas fuera del alcance devuelven 404.

## Fuente de reglas y decisiones conservadoras

Se contrastaron el modelo, triggers, matriz de capacidades y documentación A3–A5 del repositorio. La fuente PDF original v1.1 no está disponible entre los adjuntos actuales; no se atribuyen nuevas reglas al profesor ni se inventa una correspondencia completa RN-01–RN-34/RSUB. El prompt A6, el modelo aprobado persistido y los antecedentes del repositorio sustentan esta implementación.

Decisiones conservadoras explícitas: ADMIN no hereda creación/decisión/cancelación; DEVELOPER solo consulta sus solicitudes; un rechazo cierra de inmediato; cancelación únicamente por solicitante pendiente; se exige VERIFIED; no se decide un snapshot histórico desconocido. La política explícita de cero aprobaciones se conserva porque CHECK permite cero y el seed DEVELOPMENT aprobado lo utiliza. Cero con política vigente no equivale a ausencia de política.

## Incremento PostgreSQL

`202611300007_approval_engine` conserva las seis migraciones anteriores. No añade tablas ni FK; agrega una columna nullable idempotency_key e índice único por organización/solicitante/clave, y un índice único parcial de políticas activas por ambiente. Antes de aplicarla se comprobó que desarrollo no tenía políticas activas ambiguas. Si otra base las tiene, la migración falla sin desactivar ni borrar filas.

Se revoca DELETE ordinario en solicitudes y políticas. Funciones invoker con search_path fijo y EXECUTE público revocado complementan los triggers A3: identidad/creador de políticas inmutables; título, justificación, clave y fecha de creación enviados inmutables; solicitudes nuevas pendientes; transición terminal fechada y consistente; APPROVED exige votos suficientes, ningún rechazo y evidencia de riesgo cuando corresponda; REJECTED exige decisión de rechazo. Nuevas decisiones bloquean la solicitud, requieren pendiente y membresía APPROVER ACTIVE, y validan fecha/comentario.

Se conservan sin modificaciones protect_request_snapshot, check_approval_identity, protect_approval_history, FORCE RLS, FK compuestas, ACL de identidad y los privilegios administrativos separados. El rol empresarial mantiene SELECT/INSERT/UPDATE preparados por A3, con restricciones adicionales y sin BYPASSRLS. El backend y sus credenciales siguen siendo frontera confiable: RLS no certifica roles ante SQL arbitrario con credenciales robadas. El administrador/migrador puede alterar controles; no se utiliza desde HTTP.

Históricos A3/A5 con snapshots sin schemaVersion se pueden consultar, pero nuevas decisiones reciben 409 en lugar de inferir requisitos ausentes. No se reescriben esas filas.

Seguridad de entrada y respuesta: contratos cerrados, UUID, límites numéricos/textuales, paginación y orden estable. Se mantienen cookies HttpOnly, CSRF, Origin exacto, cuerpo máximo, errores sanitizados y rate limiting A4/A5. Comentarios se guardan únicamente como evidencia empresarial; Outbox recibe solo commentProvided y campos de auditoría permitidos.

Referencias: [API](api.md), [políticas y solicitudes](policies-requests.md), [decisiones y concurrencia](approvals-concurrency.md), [Outbox](outbox.md), [pruebas](testing.md).
