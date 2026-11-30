# Proyectos, versiones e incidentes — A5

## Proyectos y ambientes

ADMIN crea proyectos ACTIVE con name, slug propio único, descripción/tecnología opcionales y responsable opcional. Nombre 1–150, slug 1–100 con minúsculas/números/guiones. Responsable: membresía ACTIVE de la misma empresa con rol ADMIN/DEVELOPER. Nunca se recibe organization_id ni actor del cliente. El proyecto no se traslada de empresa ni se borra desde API.

Se permite ACTIVE ↔ INACTIVE y ACTIVE/INACTIVE → ARCHIVED. Repetir el mismo estado no duplica eventos. ARCHIVED solo admite consulta; no se reactiva o edita mediante operaciones ordinarias. Se conservan versiones, ambientes, solicitudes e incidentes. La cuota cuenta ACTIVE y se comprueba también en reactivaciones concurrentes.

Crear proyecto no crea ambientes, repositorios ni políticas automáticamente. ADMIN puede crear DEVELOPMENT/STAGING/PRODUCTION (únicos por proyecto) y editar nombre, githubEnvironmentName o isActive en un proyecto ACTIVE. Código y proyecto son inmutables. No se crean ni modifican políticas de aprobación A6 ni permisos de workflow. RN-07 se completará con repositorios legítimos A7; un proyecto recién preparado no se presenta como listo para desplegar.

## Versiones

ADMIN/DEVELOPER registra una versión únicamente si proyecto, repositorio y su instalación pertenecen al tenant y están activos. Se exige repositoryId, versionLabel (1–50, etiqueta razonable, no obliga SemVer), commitSha completo de 40/64 hex y sourceRef (1–255, sin patrones Git inválidos/control). La etiqueta es única por proyecto. El actor proviene de la autorización transaccional.

La comprobación local de SHA valida formato; la respuesta siempre crea verification_status PENDING. No se consulta GitHub ni se permite enviar VERIFIED. La base demo no tiene repositorios de GitHub: el alta queda correctamente condicionada a A7. Los fixtures aislados prueban esta lógica sin fingir integración real en desarrollo.

Solo releaseNotes es editable antes de cualquier solicitud que use la versión. Se bloquea la fila antes de comprobar referencias y escribir. Etiqueta, SHA, ref, repositorio, proyecto, autor y estado de verificación no se editan por API. Al quedar utilizada, también se congelan notas/etiqueta/autor/fecha mediante el trigger incremental; se conservan los triggers SHA/ref anteriores. El detalle muestra conteo de solicitudes y GET requests permite consultarlas paginadas, sin crearlas ni aprobarlas.

## Incidentes

ADMIN/OPERATOR registra incidentes manuales o asociados a una ejecución existente del mismo proyecto/empresa. Un vínculo ajeno recibe 404. La migración A3 `202611290004_project_integrity` sigue comprobándolo en PostgreSQL. No hay ejecución sintética creada por la API. Un incidente nuevo requiere proyecto ACTIVE, título 1–200, descripción 10–8000, severidad LOW/MEDIUM/HIGH/CRITICAL y responsable opcional ADMIN/OPERATOR ACTIVE de la empresa.

El actor y las fechas se asignan en servidor. Las referencias técnicas se reciben solo al crear; PATCH no permite cambiar proyecto, ejecución, autor o fecha. Los incidentes asociados a ejecución quedan también protegidos por SQL. Se preserva el contrato SQL previo para un incidente manual todavía sin ejecución, cuya vinculación futura siempre debe superar el trigger de A3.

Transiciones:

| Desde         | Hacia                    |
| ------------- | ------------------------ |
| OPEN          | INVESTIGATING o RESOLVED |
| INVESTIGATING | OPEN o RESOLVED          |
| RESOLVED      | CLOSED                   |
| CLOSED        | Ninguna                  |

Resolver requiere notas de 10–8000 y establece resolved_at en servidor. Cerrar conserva ambas. RESOLVED/CLOSED no admiten edición de metadata ni reapertura ordinaria. No existe borrado físico. Se pueden resolver/cerrar incidentes históricos de proyectos desactivados/archivados: esa conservación no permite crear nuevas operaciones técnicas en el proyecto.

El detalle conserva la referencia a ejecución/solicitud y, si existe, su run externo como string para evitar pérdida de precisión de BIGINT. El listado permite proyecto, estado, severidad, búsqueda por título y paginación; no consulta ejecuciones de otro tenant. Cada modificación confirmada produce intención Outbox en su transacción.
