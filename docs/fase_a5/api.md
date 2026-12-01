# Contratos REST empresariales — A5

Prefijo `/api`. Todas las rutas requieren cookie de sesión válida y organización activa A4. Mutaciones exigen JSON, Origin autorizado y X-CSRF-Token obtenido con GET `/api/auth/csrf`. No se acepta organization_id, user_id ni actor en cuerpos; tampoco autoridad por headers. UUID de recursos ajenos se trata como inexistente. Consulta [RBAC y transacciones](architecture-security.md).

Entradas camelCase; recursos persistidos snake_case, timestamps ISO 8601, UUID string. BIGINT GitHub se devuelve como string en el detalle técnico. Tipos comunes en `packages/shared/src/index.ts`. Las respuestas individuales devuelven el recurso directamente, salvo miembro (`{member: ...}`); los listados usan `{items,total,page,limit}`.

## Listados

`page` entero 1–1001, `limit` 1–100, por defecto 1/20. Orden estable con fecha e ID (miembros por creación ascendente, proyectos/versiones/incidentes/historial descendente); ambientes por código/ID. La paginación por offset no garantiza una fotografía estable entre distintas peticiones bajo escrituras concurrentes. Máximo offset 100000. No se permiten query strings desconocidas ni arrays en filtros escalares. GET de detalles/current/quotas no recibe query; mutaciones tampoco.

## Miembros

| Método/ruta                    | Permiso       | Entrada y respuesta                                                           |
| ------------------------------ | ------------- | ----------------------------------------------------------------------------- |
| GET `/members`                 | ADMIN/AUDITOR | page/limit; miembros con nombre/email/rol/estado/fechas, sin secretos         |
| GET `/members/:id`             | ADMIN/AUDITOR | `{member: MemberResource}`                                                    |
| PATCH `/members/:id/role`      | ADMIN         | `{role: ADMIN/DEVELOPER/APPROVER/OPERATOR/AUDITOR}`; ID/rol/estado/revoked_at |
| POST `/members/:id/revoke`     | ADMIN         | `{}`; membresía revocada                                                      |
| POST `/members/:id/reactivate` | ADMIN         | `{}`; membresía reactivada si hay capacidad                                   |
| GET `/invitations`             | ADMIN         | page/limit; PENDING no vencidas, sin token/hash/enlace                        |

Se reutilizan POST `/organizations/:id/invitations`, `/invitations/preview` y `/invitations/accept` de A4. No hay otra alta ni un enlace recuperable desde el listado.

## Suscripción y cuotas

| Método/ruta                      | Permiso | Entrada y respuesta                                                          |
| -------------------------------- | ------- | ---------------------------------------------------------------------------- |
| GET `/subscription`              | Todos   | `{subscription,month,users,projects,repositories,executions,simulated:true}` |
| GET `/subscription/history`      | Todos   | page/limit; movimientos prev/new plan, actor, motivo y fecha                 |
| POST `/subscription/change-plan` | ADMIN   | `{plan: TEAM/BUSINESS/ENTERPRISE,reason?:string}`                            |
| POST `/subscription/suspend`     | ADMIN   | `{reason?:string}`                                                           |
| POST `/subscription/reactivate`  | ADMIN   | `{reason?:string}`                                                           |
| GET `/quotas`                    | Todos   | QuotaSnapshot con suscripción, plan canónico y consumo                       |

Cambios responden `{id,plan,changeType,simulated:true}`. reason 1–1000 cuando se proporciona. No hay datos bancarios. Un límite NULL se conserva NULL en API. El historial paginado es separado del recurso actual para no crecer sin límite.

Ejemplo de downgrade rechazado:

```json
{
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "El uso actual excede los límites del plan solicitado.",
    "restrictions": [{ "resource": "projects", "used": 3, "limit": 2 }]
  }
}
```

## Proyectos y ambientes

| Método/ruta                                       | Permiso | Entrada y respuesta                                         |
| ------------------------------------------------- | ------- | ----------------------------------------------------------- |
| GET `/projects`                                   | Todos   | page/limit, status, q (nombre/slug)                         |
| POST `/projects`                                  | ADMIN   | ProjectInput; 201 ProjectResource ACTIVE                    |
| GET `/projects/:id`                               | Todos   | Proyecto, conteos históricos y responsibleNeedsReassignment |
| PATCH `/projects/:id`                             | ADMIN   | Subconjunto no vacío de ProjectInput                        |
| POST `/projects/:id/status`                       | ADMIN   | `{status: ACTIVE/INACTIVE/ARCHIVED}`                        |
| POST `/projects/:id/archive`                      | ADMIN   | `{}`; proyecto ARCHIVED                                     |
| GET `/projects/:id/environments`                  | Todos   | page/limit; ambientes propios                               |
| POST `/projects/:id/environments`                 | ADMIN   | `{name,code,githubEnvironmentName?}`; 201                   |
| PATCH `/projects/:id/environments/:environmentId` | ADMIN   | `{name?,githubEnvironmentName?,isActive?}` no vacío         |

ProjectInput:

```json
{
  "name": "Servicio de pedidos",
  "slug": "servicio-pedidos",
  "description": "API empresarial",
  "technology": "Node.js",
  "responsibleMembershipId": null
}
```

description 1–5000 o NULL; technology 1–100 o NULL; responsable UUID o NULL; opcionales al crear. Ambientes: nombre 1–100, code DEVELOPMENT/STAGING/PRODUCTION, githubEnvironmentName 1–100 o NULL. No se reciben reglas de aprobación ni asociaciones de workflows.

## Versiones

| Método/ruta                   | Permiso         | Entrada y respuesta                                                |
| ----------------------------- | --------------- | ------------------------------------------------------------------ |
| GET `/projects/:id/versions`  | Todos           | page/limit, verificationStatus PENDING/VERIFIED/INVALID            |
| POST `/projects/:id/versions` | ADMIN/DEVELOPER | VersionInput; 201 VersionResource PENDING                          |
| GET `/versions/:id`           | Todos           | Versión y conteo de solicitudes                                    |
| GET `/versions/:id/requests`  | Todos           | page/limit; ID/folio/título/estado/fecha de referencias existentes |
| PATCH `/versions/:id`         | ADMIN/DEVELOPER | `{releaseNotes:string                                              | null}` antes de uso |

VersionInput requiere repositoryId UUID propio del proyecto, versionLabel razonable 1–50, commitSha 40/64 hex, sourceRef 1–255. releaseNotes opcional 1–8000 o NULL. No se acepta verificationStatus, actor ni modificación de identidad. Sin repositorio legítimo todavía vinculado, devuelve 404; la API no lo inventa. Registrar una versión PENDING no prueba existencia remota del SHA.

## Incidentes

| Método/ruta                   | Permiso        | Entrada y respuesta                                                     |
| ----------------------------- | -------------- | ----------------------------------------------------------------------- |
| GET `/incidents`              | Todos          | page/limit, projectId, status, severity, q (título)                     |
| POST `/incidents`             | ADMIN/OPERATOR | IncidentInput; 201 IncidentResource OPEN                                |
| GET `/incidents/:id`          | Todos          | Incidente, referencia técnica y assignedNeedsReassignment               |
| PATCH `/incidents/:id`        | ADMIN/OPERATOR | title/description/severity/assignedToMembershipId, subconjunto no vacío |
| POST `/incidents/:id/status`  | ADMIN/OPERATOR | `{status: OPEN/INVESTIGATING}` según transición                         |
| POST `/incidents/:id/resolve` | ADMIN/OPERATOR | `{resolutionNotes:string}` 10–8000                                      |
| POST `/incidents/:id/close`   | ADMIN/OPERATOR | `{}`; solo desde RESOLVED                                               |

IncidentInput: projectId UUID, pipelineExecutionId UUID opcional, title 1–200, description 10–8000, severity LOW/MEDIUM/HIGH/CRITICAL y assignedToMembershipId UUID/NULL opcional. Fecha/autor/estado inicial los decide el servidor. Transiciones en [reglas de recursos](projects-versions-incidents.md).

## Errores y alcance

200 consulta/actualización, 201 creación. 401 sesión inválida/ausente; 403 capacidad/contexto/CSRF/Origin; 404 recurso ajeno/ausente; 409 estado, cuota, unicidad o conflicto; 422 UUID/body/query/filtro inválido; 429 límite; 503 dependencia no disponible. Se conservan 400 JSON inválido, 413 cuerpo excesivo y 415 tipo de contenido A4. `error.fields` solo contiene nombres de campos. No se devuelven SQL, stack, contraseñas o hashes.

No se exponen DELETE, reservas, dispatch, solicitudes/aprobaciones nuevas, pagos, GitHub remoto, webhooks, Outbox publisher ni AWS. La ausencia de esas rutas devuelve 404, sin simular éxito.
