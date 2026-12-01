# API REST — A6

Todas las rutas usan prefijo /api, sesión A4 y organización activa. Mutaciones: JSON, Origin exacto y X-CSRF-Token. No cambia el frontend A2. Servicios, roles y visibilidad en [seguridad](architecture-security.md).

| Método y ruta                                                 | Capacidad / resultado                                                     |
| ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| GET /approval-policies                                        | policy.read; filtros environmentId, isActive=true/false                   |
| GET /approval-policies/:id                                    | policy.read; política propia                                              |
| POST /approval-policies                                       | policy.manage ADMIN; 201                                                  |
| PATCH /approval-policies/:id                                  | policy.manage ADMIN; 200                                                  |
| POST /approval-policies/:id/activate                          | policy.manage ADMIN, cuerpo {}                                            |
| POST /approval-policies/:id/deactivate                        | policy.manage ADMIN, cuerpo {}                                            |
| GET /projects/:id/environments/:environmentId/approval-policy | policy.read; {policy} activa o null; valida relación proyecto/ambiente    |
| GET /deployment-requests                                      | request.read; paginada y filtrada por alcance del actor                   |
| GET /deployment-requests/pending                              | request.read; filtro adicional PENDING_APPROVAL; registrada antes de /:id |
| POST /deployment-requests                                     | request.create DEVELOPER; 201, también en reintentos idénticos            |
| GET /deployment-requests/:id                                  | request.read; recurso y snapshot                                          |
| GET /deployment-requests/:id/approvals                        | request.read; decisiones paginadas                                        |
| POST /deployment-requests/:id/cancel                          | request.cancel DEVELOPER solicitante; 200                                 |
| POST /deployment-requests/:id/approve                         | approval.decide APPROVER; 200 {approval,request}                          |
| POST /deployment-requests/:id/reject                          | approval.decide APPROVER; 200 {approval,request}                          |

Listados: page 1–1001 y limit 1–100, por defecto 1/20; {items,total,page,limit}. Políticas/solicitudes por fecha descendente e id; votos por decided_at/id ascendente. Solicitudes admiten projectId, environmentId, status=PENDING_APPROVAL/APPROVED/REJECTED/CANCELLED y q (título 1–100). pending aplica AND: status=APPROVED devuelve lista vacía. Se rechazan filtros desconocidos, UUID inválidos y queries en mutaciones.

## Contratos de entrada

Crear política:

```json
{
  "environmentId": "<UUID propio>",
  "requiredApprovals": 2,
  "preventSelfApproval": true,
  "requireOperator": true,
  "riskThreshold": null,
  "blockHighRisk": false,
  "isActive": true
}
```

Los UUID entre ángulos son marcadores, no valores operativos. Solo environmentId y requiredApprovals son obligatorios al crear; los demás usan los valores mostrados. PATCH admite subconjunto no vacío de requiredApprovals, preventSelfApproval, requireOperator, riskThreshold y blockHighRisk. Identidad e isActive no se reciben por PATCH. Cantidad entera >=0 hasta Int PostgreSQL; umbral NULL/0–100; preventSelfApproval solo true.

Enviar solicitud:

```json
{
  "projectId": "<UUID propio>",
  "environmentId": "<UUID del proyecto>",
  "versionId": "<UUID de versión VERIFIED>",
  "workflowId": "<UUID autorizado del repositorio de la versión>",
  "idempotencyKey": "<UUID nuevo por operación, conservado en reintentos>",
  "title": "Liberación de pedidos",
  "justification": "Desplegar la corrección autorizada del servicio"
}
```

title 1–200 y justification 10–8000, trim y controles de texto A5. Los identificadores se normalizan a minúsculas. No hay SHA, ref, actor, empresa, snapshot, folio, fecha o estado autoritativos en entrada. Se devuelve el recurso SQL con timestamps ISO y snapshot versionado; idempotency_key puede ser NULL en históricos anteriores a A6.

approve: {} o {comment:string 1–2000}; reject: {comment:string 10–2000}. cancel: {reason:SUPERSEDED|INCORRECT_REQUEST|NO_LONGER_NEEDED}. Los valores finales se deciden en servidor. No existen PATCH/DELETE de solicitudes o decisiones. Tipos para clientes en packages/shared: ApprovalPolicyInput/Resource/Snapshot, DeploymentRequestInput/Resource/Status, ApprovalResource/Result y CancellationReason.

## Errores

Crear, editar o activar una política que combine requiredApprovals=0 con riskThreshold distinto de NULL o blockHighRisk=true devuelve 409 CONFLICT: «Las políticas con cero aprobaciones no pueden exigir evaluación de riesgo.». PATCH comprueba el estado completo resultante. Las políticas históricas incoherentes se pueden consultar, desactivar y reparar mediante una actualización coherente; el envío también las rechaza antes de crear una solicitud. Cero sin condiciones de riesgo conserva su comportamiento.

Se conserva {error:{code,message,fields?,restrictions?}} sanitizado. 401 sin sesión; 403 sin capacidad/CSRF/Origin o SELF_APPROVAL; 404 recurso ajeno/ausente/invisible o política/permiso ausente; 409 estado/duplicado contradictorio/política activa duplicada/versión sin verificar/recursos inactivos/riesgo; 422 formato o campos no permitidos; 429 limitador; 503 dependencia no disponible. No se devuelven SQL, stack, secretos ni estados de terceros.
