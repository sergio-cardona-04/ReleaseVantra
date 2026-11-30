# Modelo relacional — A3

Fuente: Plan para ReleaseVantra, PDF entregado por el usuario el 2026-11-29, 43 páginas; modelo v1.1 pp. 15–32 y seguridad pp. 35–36. SHA-256: E2BFA945A66C527D45C99D381CC7C991DA064ACFC2F95EDD71835D3229DA6D20. Se utiliza solo lo necesario para A3; sus tareas globales no amplían el alcance autorizado.

26 tablas, 26 enums y 65 FK reales. Fuente ejecutable: [schema.prisma](../../apps/api/prisma/schema.prisma) y [migraciones SQL](../../apps/api/prisma/migrations/). El [diagrama](entity-relationship.md) representa las FK; la nulabilidad aparece en este diccionario. _prisma_migrations es técnica y no cuenta entre las 26.

## Convenciones y normalización

PK UUID generadas por backend con @default(uuid()) de Prisma; SQL directo debe proporcionar UUID. SQL snake_case, Prisma conserva esos nombres para trazabilidad. TIMESTAMPTZ(6) y servidor UTC, precios en centavos INTEGER y externos BIGINT. JSONB solo para snapshots, factores y payloads previstos, sin sustituir relaciones. Usuario global separado de membresía por organización; suscripción actual separada de movimientos, solicitud administrativa separada de intentos técnicos. Sin campos bancarios ni secretos en código.

Todas las referencias usan ON DELETE/UPDATE RESTRICT, sin cascadas históricas. Tablas empresariales tienen UNIQUE(organization_id,id). Versiones, ambientes y repositorios añaden claves con project_id para vincular solicitudes al mismo proyecto. Compuestos redundantes en repositorio/proyecto y reserva/ejecución permiten representar relaciones 1:1 en Prisma sin cambiar su semántica.

## Restricciones e índices

- Únicos: email normalizado, slug de organización, membresía org/usuario, proyecto org/slug, ambiente proyecto/código, versión proyecto/etiqueta, suscripción/org, consumo org/mes, solicitud org/folio y decisión solicitud/aprobador.
- Identificadores de GitHub únicos en su ámbito: instalación global, repositorio global, workflow por repositorio, delivery global y run global cuando existe. Claves idempotentes por organización; correlación de dispatch única.
- CHECK: cuotas/contadores no negativos, intentos positivos, riesgo 0–100, primer día del mes UTC, final de periodo posterior al inicio, invitación expira tras creación, SHA completo 40/64 hex, payloads objeto y asociaciones externas coherentes. NULL Enterprise significa sin cuota comercial, no infraestructura infinita.
- Índices org/estado/fecha y solicitud para consultas; pendientes Outbox/jobs/invitaciones. Índices parciales: una política activa por ambiente y un intento activo por solicitud, incluyendo UNKNOWN junto con REQUESTED, DISPATCHING, QUEUED e IN_PROGRESS.
- Triggers y privilegios protegen identidad, snapshots, versiones usadas, decisiones, intentos, resultados terminales y evidencia Outbox. Ver [seguridad](security.md).

La cuarta migración, `202611290004_project_integrity`, añade dos controles SQL sin columnas, tablas ni FK nuevas: incidents valida organización/proyecto de la ejecución mediante su solicitud (INSERT/UPDATE, vínculo opcional), y github_repositories conserva project_id desde su creación. Los padres usados por la validación del incidente ya son inmutables. La asociación fija del repositorio protege permisos workflow/ambiente incluso sin versiones y evita carreras con altas concurrentes de permisos, conservando los metadatos editables. Ver [justificación de seguridad](security.md).

Prisma representa columnas, enums, FK, uniques e índices ordinarios. CHECK, índices parciales, RLS, funciones, triggers y permisos se mantienen en SQL versionado. No se activa la función experimental partialIndexes; las relaciones políticas/ambiente y ejecuciones/solicitud siguen siendo colecciones porque la unicidad solo afecta un subconjunto de estados. No sustituir migraciones por db push ni eliminar SQL al evolucionar el modelo.

## Diccionario completo

### users

| Columna           | Tipo PostgreSQL  | NULL |
| ----------------- | ---------------- | ---- |
| id (PK)           | UUID             | No   |
| first_name        | VARCHAR(100)     | No   |
| last_name         | VARCHAR(150)     | No   |
| email             | VARCHAR(255)     | No   |
| password_hash     | TEXT             | No   |
| status            | ENUM user_status | No   |
| email_verified_at | TIMESTAMPTZ(6)   | Sí   |
| last_login_at     | TIMESTAMPTZ(6)   | Sí   |
| created_at        | TIMESTAMPTZ(6)   | No   |
| updated_at        | TIMESTAMPTZ(6)   | No   |

### organizations

| Columna     | Tipo PostgreSQL          | NULL |
| ----------- | ------------------------ | ---- |
| id (PK)     | UUID                     | No   |
| slug        | VARCHAR(80)              | No   |
| name        | VARCHAR(150)             | No   |
| description | TEXT                     | Sí   |
| industry    | VARCHAR(100)             | Sí   |
| timezone    | VARCHAR(80)              | No   |
| status      | ENUM organization_status | No   |
| created_at  | TIMESTAMPTZ(6)           | No   |
| updated_at  | TIMESTAMPTZ(6)           | No   |

### memberships

| Columna         | Tipo PostgreSQL        | NULL |
| --------------- | ---------------------- | ---- |
| id (PK)         | UUID                   | No   |
| organization_id | UUID                   | No   |
| user_id         | UUID                   | No   |
| role            | ENUM membership_role   | No   |
| status          | ENUM membership_status | No   |
| joined_at       | TIMESTAMPTZ(6)         | Sí   |
| revoked_at      | TIMESTAMPTZ(6)         | Sí   |
| created_at      | TIMESTAMPTZ(6)         | No   |
| updated_at      | TIMESTAMPTZ(6)         | No   |

### sessions

| Columna                | Tipo PostgreSQL | NULL |
| ---------------------- | --------------- | ---- |
| id (PK)                | UUID            | No   |
| user_id                | UUID            | No   |
| session_token_hash     | VARCHAR(255)    | No   |
| active_organization_id | UUID            | Sí   |
| expires_at             | TIMESTAMPTZ(6)  | No   |
| last_seen_at           | TIMESTAMPTZ(6)  | No   |
| revoked_at             | TIMESTAMPTZ(6)  | Sí   |
| created_at             | TIMESTAMPTZ(6)  | No   |

### organization_invitations

| Columna                  | Tipo PostgreSQL        | NULL |
| ------------------------ | ---------------------- | ---- |
| id (PK)                  | UUID                   | No   |
| organization_id          | UUID                   | No   |
| email                    | VARCHAR(255)           | No   |
| role                     | ENUM membership_role   | No   |
| invited_by_membership_id | UUID                   | No   |
| invitation_token_hash    | TEXT                   | No   |
| status                   | ENUM invitation_status | No   |
| expires_at               | TIMESTAMPTZ(6)         | No   |
| accepted_at              | TIMESTAMPTZ(6)         | Sí   |
| created_at               | TIMESTAMPTZ(6)         | No   |

### plans

| Columna                 | Tipo PostgreSQL | NULL |
| ----------------------- | --------------- | ---- |
| id (PK)                 | UUID            | No   |
| code                    | ENUM plan_code  | No   |
| name                    | VARCHAR(80)     | No   |
| description             | TEXT            | No   |
| price_usd_cents         | INTEGER         | No   |
| max_users               | INTEGER         | Sí   |
| max_projects            | INTEGER         | Sí   |
| max_repositories        | INTEGER         | Sí   |
| max_monthly_executions  | INTEGER         | Sí   |
| advanced_analytics      | BOOLEAN         | No   |
| report_exports          | BOOLEAN         | No   |
| risk_intelligence       | BOOLEAN         | No   |
| automated_risk_policies | BOOLEAN         | No   |
| is_active               | BOOLEAN         | No   |
| created_at              | TIMESTAMPTZ(6)  | No   |
| updated_at              | TIMESTAMPTZ(6)  | No   |

### subscriptions

| Columna              | Tipo PostgreSQL          | NULL |
| -------------------- | ------------------------ | ---- |
| id (PK)              | UUID                     | No   |
| organization_id      | UUID                     | No   |
| plan_id              | UUID                     | No   |
| status               | ENUM subscription_status | No   |
| started_at           | TIMESTAMPTZ(6)           | No   |
| current_period_start | TIMESTAMPTZ(6)           | No   |
| current_period_end   | TIMESTAMPTZ(6)           | No   |
| suspended_at         | TIMESTAMPTZ(6)           | Sí   |
| created_at           | TIMESTAMPTZ(6)           | No   |
| updated_at           | TIMESTAMPTZ(6)           | No   |

### subscription_changes

| Columna                  | Tipo PostgreSQL               | NULL |
| ------------------------ | ----------------------------- | ---- |
| id (PK)                  | UUID                          | No   |
| organization_id          | UUID                          | No   |
| subscription_id          | UUID                          | No   |
| previous_plan_id         | UUID                          | Sí   |
| new_plan_id              | UUID                          | No   |
| change_type              | ENUM subscription_change_type | No   |
| changed_by_membership_id | UUID                          | No   |
| reason                   | TEXT                          | Sí   |
| changed_at               | TIMESTAMPTZ(6)                | No   |

### monthly_usage

| Columna             | Tipo PostgreSQL | NULL |
| ------------------- | --------------- | ---- |
| id (PK)             | UUID            | No   |
| organization_id     | UUID            | No   |
| period_start_utc    | DATE            | No   |
| consumed_executions | INTEGER         | No   |
| reserved_executions | INTEGER         | No   |
| last_execution_at   | TIMESTAMPTZ(6)  | Sí   |
| created_at          | TIMESTAMPTZ(6)  | No   |
| updated_at          | TIMESTAMPTZ(6)  | No   |

### execution_quota_reservations

| Columna               | Tipo PostgreSQL         | NULL |
| --------------------- | ----------------------- | ---- |
| id (PK)               | UUID                    | No   |
| organization_id       | UUID                    | No   |
| monthly_usage_id      | UUID                    | No   |
| pipeline_execution_id | UUID                    | No   |
| status                | ENUM reservation_status | No   |
| reserved_at           | TIMESTAMPTZ(6)          | No   |
| consumed_at           | TIMESTAMPTZ(6)          | Sí   |
| released_at           | TIMESTAMPTZ(6)          | Sí   |

### projects

| Columna                   | Tipo PostgreSQL     | NULL |
| ------------------------- | ------------------- | ---- |
| id (PK)                   | UUID                | No   |
| organization_id           | UUID                | No   |
| name                      | VARCHAR(150)        | No   |
| slug                      | VARCHAR(100)        | No   |
| description               | TEXT                | Sí   |
| technology                | VARCHAR(100)        | Sí   |
| responsible_membership_id | UUID                | Sí   |
| status                    | ENUM project_status | No   |
| created_at                | TIMESTAMPTZ(6)      | No   |
| updated_at                | TIMESTAMPTZ(6)      | No   |

### environments

| Columna                 | Tipo PostgreSQL       | NULL |
| ----------------------- | --------------------- | ---- |
| id (PK)                 | UUID                  | No   |
| organization_id         | UUID                  | No   |
| project_id              | UUID                  | No   |
| name                    | VARCHAR(100)          | No   |
| code                    | ENUM environment_code | No   |
| github_environment_name | VARCHAR(100)          | Sí   |
| is_active               | BOOLEAN               | No   |
| created_at              | TIMESTAMPTZ(6)        | No   |
| updated_at              | TIMESTAMPTZ(6)        | No   |

### versions

| Columna                  | Tipo PostgreSQL          | NULL |
| ------------------------ | ------------------------ | ---- |
| id (PK)                  | UUID                     | No   |
| organization_id          | UUID                     | No   |
| project_id               | UUID                     | No   |
| repository_id            | UUID                     | No   |
| version_label            | VARCHAR(50)              | No   |
| commit_sha               | VARCHAR(64)              | No   |
| source_ref               | VARCHAR(255)             | No   |
| release_notes            | TEXT                     | Sí   |
| verification_status      | ENUM verification_status | No   |
| created_by_membership_id | UUID                     | No   |
| created_at               | TIMESTAMPTZ(6)           | No   |

### approval_policies

| Columna                  | Tipo PostgreSQL | NULL |
| ------------------------ | --------------- | ---- |
| id (PK)                  | UUID            | No   |
| organization_id          | UUID            | No   |
| environment_id           | UUID            | No   |
| required_approvals       | INTEGER         | No   |
| prevent_self_approval    | BOOLEAN         | No   |
| require_operator         | BOOLEAN         | No   |
| risk_threshold           | INTEGER         | Sí   |
| block_high_risk          | BOOLEAN         | No   |
| is_active                | BOOLEAN         | No   |
| created_by_membership_id | UUID            | No   |
| created_at               | TIMESTAMPTZ(6)  | No   |
| updated_at               | TIMESTAMPTZ(6)  | No   |

### github_installations

| Columna                | Tipo PostgreSQL          | NULL |
| ---------------------- | ------------------------ | ---- |
| id (PK)                | UUID                     | No   |
| organization_id        | UUID                     | No   |
| github_installation_id | BIGINT                   | No   |
| github_account_id      | BIGINT                   | No   |
| github_account_login   | VARCHAR(255)             | No   |
| github_account_type    | ENUM github_account_type | No   |
| status                 | ENUM installation_status | No   |
| installed_at           | TIMESTAMPTZ(6)           | No   |
| last_sync_at           | TIMESTAMPTZ(6)           | Sí   |
| suspended_at           | TIMESTAMPTZ(6)           | Sí   |
| created_at             | TIMESTAMPTZ(6)           | No   |
| updated_at             | TIMESTAMPTZ(6)           | No   |

### github_repositories

| Columna              | Tipo PostgreSQL            | NULL |
| -------------------- | -------------------------- | ---- |
| id (PK)              | UUID                       | No   |
| organization_id      | UUID                       | No   |
| installation_id      | UUID                       | No   |
| project_id           | UUID                       | No   |
| github_repository_id | BIGINT                     | No   |
| owner_login          | VARCHAR(255)               | No   |
| name                 | VARCHAR(255)               | No   |
| full_name            | VARCHAR(512)               | No   |
| default_branch       | VARCHAR(255)               | No   |
| visibility           | ENUM repository_visibility | No   |
| status               | ENUM repository_status     | No   |
| last_sync_at         | TIMESTAMPTZ(6)             | Sí   |
| created_at           | TIMESTAMPTZ(6)             | No   |
| updated_at           | TIMESTAMPTZ(6)             | No   |

### github_workflows

| Columna            | Tipo PostgreSQL | NULL |
| ------------------ | --------------- | ---- |
| id (PK)            | UUID            | No   |
| organization_id    | UUID            | No   |
| repository_id      | UUID            | No   |
| github_workflow_id | BIGINT          | No   |
| name               | VARCHAR(255)    | No   |
| file_path          | VARCHAR(512)    | No   |
| github_state       | VARCHAR(50)     | No   |
| supports_dispatch  | BOOLEAN         | No   |
| is_authorized      | BOOLEAN         | No   |
| last_sync_at       | TIMESTAMPTZ(6)  | Sí   |
| created_at         | TIMESTAMPTZ(6)  | No   |
| updated_at         | TIMESTAMPTZ(6)  | No   |

### workflow_environment_permissions

| Columna         | Tipo PostgreSQL | NULL |
| --------------- | --------------- | ---- |
| id (PK)         | UUID            | No   |
| organization_id | UUID            | No   |
| workflow_id     | UUID            | No   |
| environment_id  | UUID            | No   |
| is_enabled      | BOOLEAN         | No   |
| created_at      | TIMESTAMPTZ(6)  | No   |

### github_webhook_deliveries

| Columna            | Tipo PostgreSQL     | NULL |
| ------------------ | ------------------- | ---- |
| id (PK)            | UUID                | No   |
| organization_id    | UUID                | Sí   |
| github_delivery_id | VARCHAR(100)        | No   |
| github_event       | VARCHAR(100)        | No   |
| github_action      | VARCHAR(100)        | Sí   |
| installation_id    | UUID                | Sí   |
| repository_id      | UUID                | Sí   |
| payload_hash       | VARCHAR(64)         | No   |
| status             | ENUM webhook_status | No   |
| attempts           | INTEGER             | No   |
| received_at        | TIMESTAMPTZ(6)      | No   |
| processed_at       | TIMESTAMPTZ(6)      | Sí   |
| error_code         | VARCHAR(100)        | Sí   |

### deployment_requests

| Columna                     | Tipo PostgreSQL     | NULL |
| --------------------------- | ------------------- | ---- |
| id (PK)                     | UUID                | No   |
| organization_id             | UUID                | No   |
| project_id                  | UUID                | No   |
| environment_id              | UUID                | No   |
| version_id                  | UUID                | No   |
| workflow_id                 | UUID                | No   |
| requested_by_membership_id  | UUID                | No   |
| request_number              | INTEGER             | No   |
| title                       | VARCHAR(200)        | No   |
| justification               | TEXT                | No   |
| target_commit_sha           | VARCHAR(64)         | No   |
| target_ref                  | VARCHAR(255)        | No   |
| required_approvals_snapshot | INTEGER             | No   |
| policy_snapshot             | JSONB               | No   |
| status                      | ENUM request_status | No   |
| submitted_at                | TIMESTAMPTZ(6)      | No   |
| decided_at                  | TIMESTAMPTZ(6)      | Sí   |
| created_at                  | TIMESTAMPTZ(6)      | No   |
| updated_at                  | TIMESTAMPTZ(6)      | No   |

### approvals

| Columna                | Tipo PostgreSQL        | NULL |
| ---------------------- | ---------------------- | ---- |
| id (PK)                | UUID                   | No   |
| organization_id        | UUID                   | No   |
| deployment_request_id  | UUID                   | No   |
| approver_membership_id | UUID                   | No   |
| decision               | ENUM approval_decision | No   |
| comment                | TEXT                   | Sí   |
| decided_at             | TIMESTAMPTZ(6)         | No   |

### pipeline_executions

| Columna                    | Tipo PostgreSQL       | NULL |
| -------------------------- | --------------------- | ---- |
| id (PK)                    | UUID                  | No   |
| organization_id            | UUID                  | No   |
| deployment_request_id      | UUID                  | No   |
| initiated_by_membership_id | UUID                  | No   |
| attempt_number             | INTEGER               | No   |
| idempotency_key            | UUID                  | No   |
| dispatch_correlation_id    | UUID                  | No   |
| github_run_id              | BIGINT                | Sí   |
| github_run_attempt         | INTEGER               | Sí   |
| github_run_url             | TEXT                  | Sí   |
| status                     | ENUM execution_status | No   |
| conclusion                 | VARCHAR(50)           | Sí   |
| error_code                 | VARCHAR(100)          | Sí   |
| requested_at               | TIMESTAMPTZ(6)        | No   |
| started_at                 | TIMESTAMPTZ(6)        | Sí   |
| completed_at               | TIMESTAMPTZ(6)        | Sí   |
| last_sync_at               | TIMESTAMPTZ(6)        | Sí   |

### incidents

| Columna                   | Tipo PostgreSQL      | NULL |
| ------------------------- | -------------------- | ---- |
| id (PK)                   | UUID                 | No   |
| organization_id           | UUID                 | No   |
| project_id                | UUID                 | No   |
| pipeline_execution_id     | UUID                 | Sí   |
| title                     | VARCHAR(200)         | No   |
| description               | TEXT                 | No   |
| severity                  | ENUM risk_level      | No   |
| status                    | ENUM incident_status | No   |
| assigned_to_membership_id | UUID                 | Sí   |
| created_by_membership_id  | UUID                 | No   |
| resolution_notes          | TEXT                 | Sí   |
| resolved_at               | TIMESTAMPTZ(6)       | Sí   |
| created_at                | TIMESTAMPTZ(6)       | No   |
| updated_at                | TIMESTAMPTZ(6)       | No   |

### risk_assessments

| Columna               | Tipo PostgreSQL    | NULL |
| --------------------- | ------------------ | ---- |
| id (PK)               | UUID               | No   |
| organization_id       | UUID               | No   |
| deployment_request_id | UUID               | No   |
| score                 | INTEGER            | No   |
| risk_level            | ENUM risk_level    | No   |
| factors               | JSONB              | No   |
| algorithm_version     | VARCHAR(30)        | No   |
| recommendation        | TEXT               | No   |
| policy_action         | ENUM policy_action | No   |
| evaluated_at          | TIMESTAMPTZ(6)     | No   |

### outbox_events

| Columna             | Tipo PostgreSQL    | NULL |
| ------------------- | ------------------ | ---- |
| id (PK)             | UUID               | No   |
| organization_id     | UUID               | No   |
| event_type          | VARCHAR(100)       | No   |
| resource_type       | VARCHAR(100)       | No   |
| resource_id         | UUID               | No   |
| actor_user_id       | UUID               | Sí   |
| actor_membership_id | UUID               | Sí   |
| request_id          | UUID               | Sí   |
| payload             | JSONB              | No   |
| status              | ENUM outbox_status | No   |
| attempts            | INTEGER            | No   |
| next_retry_at       | TIMESTAMPTZ(6)     | Sí   |
| published_at        | TIMESTAMPTZ(6)     | Sí   |
| created_at          | TIMESTAMPTZ(6)     | No   |

### integration_jobs

| Columna              | Tipo PostgreSQL | NULL |
| -------------------- | --------------- | ---- |
| id (PK)              | UUID            | No   |
| organization_id      | UUID            | No   |
| job_type             | ENUM job_type   | No   |
| related_execution_id | UUID            | Sí   |
| related_delivery_id  | UUID            | Sí   |
| idempotency_key      | UUID            | No   |
| payload              | JSONB           | No   |
| status               | ENUM job_status | No   |
| attempts             | INTEGER         | No   |
| next_retry_at        | TIMESTAMPTZ(6)  | Sí   |
| locked_until         | TIMESTAMPTZ(6)  | Sí   |
| last_error_code      | VARCHAR(100)    | Sí   |
| created_at           | TIMESTAMPTZ(6)  | No   |
| completed_at         | TIMESTAMPTZ(6)  | Sí   |

## Enums

| Tipo                     | Valores                                                                         |
| ------------------------ | ------------------------------------------------------------------------------- |
| user_status              | ACTIVE, SUSPENDED, DISABLED                                                     |
| organization_status      | ACTIVE, SUSPENDED, ARCHIVED                                                     |
| membership_role          | ADMIN, DEVELOPER, APPROVER, OPERATOR, AUDITOR                                   |
| membership_status        | ACTIVE, INVITED, REVOKED                                                        |
| invitation_status        | PENDING, ACCEPTED, EXPIRED, REVOKED                                             |
| plan_code                | TEAM, BUSINESS, ENTERPRISE                                                      |
| subscription_status      | ACTIVE, SUSPENDED, CANCELLED                                                    |
| subscription_change_type | UPGRADE, DOWNGRADE, SUSPEND, REACTIVATE                                         |
| reservation_status       | RESERVED, CONSUMED, RELEASED                                                    |
| project_status           | ACTIVE, INACTIVE, ARCHIVED                                                      |
| environment_code         | DEVELOPMENT, STAGING, PRODUCTION                                                |
| verification_status      | PENDING, VERIFIED, INVALID                                                      |
| github_account_type      | USER, ORGANIZATION                                                              |
| installation_status      | ACTIVE, SUSPENDED, REMOVED                                                      |
| repository_visibility    | PUBLIC, PRIVATE, INTERNAL                                                       |
| repository_status        | ACTIVE, INACCESSIBLE, UNLINKED                                                  |
| webhook_status           | RECEIVED, PROCESSED, FAILED, IGNORED                                            |
| request_status           | PENDING_APPROVAL, APPROVED, REJECTED, CANCELLED                                 |
| approval_decision        | APPROVED, REJECTED                                                              |
| execution_status         | REQUESTED, DISPATCHING, QUEUED, IN_PROGRESS, COMPLETED, DISPATCH_ERROR, UNKNOWN |
| risk_level               | LOW, MEDIUM, HIGH, CRITICAL                                                     |
| incident_status          | OPEN, INVESTIGATING, RESOLVED, CLOSED                                           |
| policy_action            | ALLOW, WARN, BLOCK                                                              |
| outbox_status            | PENDING, PUBLISHED, FAILED                                                      |
| job_type                 | GITHUB_DISPATCH, GITHUB_RECONCILE, WEBHOOK_PROCESS                              |
| job_status               | PENDING, PROCESSING, COMPLETED, FAILED, UNKNOWN                                 |

## Claves foráneas

Cada fila describe una FK física, incluyendo referencias directas a la organización y compuestas.

| Tabla/columnas                                                       | Referencia                                          |
| -------------------------------------------------------------------- | --------------------------------------------------- |
| memberships (organization_id)                                        | organizations (id)                                  |
| memberships (user_id)                                                | users (id)                                          |
| sessions (user_id)                                                   | users (id)                                          |
| sessions (active_organization_id)                                    | organizations (id)                                  |
| organization_invitations (organization_id)                           | organizations (id)                                  |
| subscriptions (organization_id)                                      | organizations (id)                                  |
| subscription_changes (organization_id)                               | organizations (id)                                  |
| monthly_usage (organization_id)                                      | organizations (id)                                  |
| execution_quota_reservations (organization_id)                       | organizations (id)                                  |
| projects (organization_id)                                           | organizations (id)                                  |
| environments (organization_id)                                       | organizations (id)                                  |
| versions (organization_id)                                           | organizations (id)                                  |
| approval_policies (organization_id)                                  | organizations (id)                                  |
| github_installations (organization_id)                               | organizations (id)                                  |
| github_repositories (organization_id)                                | organizations (id)                                  |
| github_workflows (organization_id)                                   | organizations (id)                                  |
| workflow_environment_permissions (organization_id)                   | organizations (id)                                  |
| github_webhook_deliveries (organization_id)                          | organizations (id)                                  |
| deployment_requests (organization_id)                                | organizations (id)                                  |
| approvals (organization_id)                                          | organizations (id)                                  |
| pipeline_executions (organization_id)                                | organizations (id)                                  |
| incidents (organization_id)                                          | organizations (id)                                  |
| risk_assessments (organization_id)                                   | organizations (id)                                  |
| outbox_events (organization_id)                                      | organizations (id)                                  |
| integration_jobs (organization_id)                                   | organizations (id)                                  |
| organization_invitations (organization_id,invited_by_membership_id)  | memberships (organization_id,id)                    |
| subscriptions (plan_id)                                              | plans (id)                                          |
| subscription_changes (organization_id,subscription_id)               | subscriptions (organization_id,id)                  |
| subscription_changes (previous_plan_id)                              | plans (id)                                          |
| subscription_changes (new_plan_id)                                   | plans (id)                                          |
| subscription_changes (organization_id,changed_by_membership_id)      | memberships (organization_id,id)                    |
| execution_quota_reservations (organization_id,monthly_usage_id)      | monthly_usage (organization_id,id)                  |
| execution_quota_reservations (organization_id,pipeline_execution_id) | pipeline_executions (organization_id,id)            |
| projects (organization_id,responsible_membership_id)                 | memberships (organization_id,id)                    |
| environments (organization_id,project_id)                            | projects (organization_id,id)                       |
| versions (organization_id,project_id)                                | projects (organization_id,id)                       |
| versions (organization_id,created_by_membership_id)                  | memberships (organization_id,id)                    |
| approval_policies (organization_id,environment_id)                   | environments (organization_id,id)                   |
| approval_policies (organization_id,created_by_membership_id)         | memberships (organization_id,id)                    |
| github_repositories (organization_id,installation_id)                | github_installations (organization_id,id)           |
| github_repositories (organization_id,project_id)                     | projects (organization_id,id)                       |
| github_workflows (organization_id,repository_id)                     | github_repositories (organization_id,id)            |
| workflow_environment_permissions (organization_id,workflow_id)       | github_workflows (organization_id,id)               |
| workflow_environment_permissions (organization_id,environment_id)    | environments (organization_id,id)                   |
| github_webhook_deliveries (organization_id,installation_id)          | github_installations (organization_id,id)           |
| github_webhook_deliveries (organization_id,repository_id)            | github_repositories (organization_id,id)            |
| deployment_requests (organization_id,project_id)                     | projects (organization_id,id)                       |
| deployment_requests (organization_id,workflow_id)                    | github_workflows (organization_id,id)               |
| deployment_requests (organization_id,requested_by_membership_id)     | memberships (organization_id,id)                    |
| approvals (organization_id,deployment_request_id)                    | deployment_requests (organization_id,id)            |
| approvals (organization_id,approver_membership_id)                   | memberships (organization_id,id)                    |
| pipeline_executions (organization_id,deployment_request_id)          | deployment_requests (organization_id,id)            |
| pipeline_executions (organization_id,initiated_by_membership_id)     | memberships (organization_id,id)                    |
| incidents (organization_id,project_id)                               | projects (organization_id,id)                       |
| incidents (organization_id,pipeline_execution_id)                    | pipeline_executions (organization_id,id)            |
| incidents (organization_id,assigned_to_membership_id)                | memberships (organization_id,id)                    |
| incidents (organization_id,created_by_membership_id)                 | memberships (organization_id,id)                    |
| risk_assessments (organization_id,deployment_request_id)             | deployment_requests (organization_id,id)            |
| outbox_events (actor_user_id)                                        | users (id)                                          |
| outbox_events (organization_id,actor_membership_id)                  | memberships (organization_id,id)                    |
| integration_jobs (organization_id,related_execution_id)              | pipeline_executions (organization_id,id)            |
| integration_jobs (organization_id,related_delivery_id)               | github_webhook_deliveries (organization_id,id)      |
| versions (organization_id,project_id,repository_id)                  | github_repositories (organization_id,project_id,id) |
| deployment_requests (organization_id,project_id,version_id)          | versions (organization_id,project_id,id)            |
| deployment_requests (organization_id,project_id,environment_id)      | environments (organization_id,project_id,id)        |

## Alcance de las garantías

RLS y restricciones se ejecutan y prueban en PostgreSQL. Cuotas concurrentes, folios transaccionales, transiciones completas, último administrador, autorización de roles y validez real GitHub pertenecen a servicios futuros. No se afirma que una FK o un SHA con formato correcto implemente esas reglas. Las migraciones no agregan tablas ajenas ni eliminan columnas del modelo aprobado.
