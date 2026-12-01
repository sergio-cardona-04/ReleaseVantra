# Outbox transaccional — A6

Se reutiliza event de A5 con organization_id, resource_type/id, actor_user_id/membership_id, event_type, created_at, payload {action,result:SUCCESS,metadata} y status=PENDING. El contexto proviene de autorización SQL vigente. No hay worker, DynamoDB, publicación ni cambios a PUBLISHED.

| event_type                            | Metadata segura                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| approval_policy.create                | environmentId, requiredApprovals, isActive                                                       |
| approval_policy.edit                  | changedFields, changes before/after para ajustes permitidos                                      |
| approval_policy.activate / deactivate | previousActive, isActive                                                                         |
| deployment_request.submit             | requestNumber, policyId, status, requiredApprovals                                               |
| approval.approve / reject             | requestId correlacionado, decision, commentProvided                                              |
| deployment_request.approve / reject   | previousStatus, status, approvalId cuando hubo voto; requiredApprovals=0 si automático explícito |
| deployment_request.cancel             | previousStatus, status, reason de enum cerrado                                                   |

No se incluyen contraseñas, hashes, cookies, tokens, cuerpos HTTP, título/justificación o contenido de comentarios. La referencia requestId correlaciona el evento de decisión con la solicitud; no se inventa un ID de trazado de red inexistente. Un envío con cero genera submit y approve porque son dos hechos de la misma transacción; un voto final genera su decisión y el estado terminal, sin duplicar el mismo hecho.

PATCH idénticos y reintentos idempotentes no emiten eventos. Errores de integridad, falta de riesgo o conflictos revierten negocio y Outbox. Las pruebas inyectan un conflicto empresarial después de observar la inserción Outbox dentro de la transacción y comprueban que ninguna evidencia queda confirmada. protect_outbox_event A3 conserva inmutables identidad/payload; la auditoría de intentos denegados o fallos externos y publicación futura no se simulan en A6.
