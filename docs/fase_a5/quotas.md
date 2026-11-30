# Cuotas y reservas — A5

Todas las verificaciones consultan subscriptions/plans SQL. Un valor NULL significa ausencia de límite comercial. La respuesta muestra used, limit, remaining (NULL sin límite) y state AVAILABLE/FULL/EXCEEDED/UNLIMITED/SUSPENDED. Los datos empresariales siguen sujetos a RLS y capacidades.

| Recurso      | Consumo                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------- |
| Usuarios     | Membresías ACTIVE + invitaciones PENDING no vencidas según el reloj PostgreSQL; mismo criterio A4 |
| Proyectos    | Solo ACTIVE, conforme a FAR-05 del plan aprobado                                                  |
| Repositorios | ACTIVE e INACCESSIBLE; UNLINKED no cuenta, pero conserva historial                                |
| Ejecuciones  | consumed_executions + reserved_executions de monthly_usage para el mes UTC                        |

INACTIVE y ARCHIVED liberan cuota de proyectos. Reactivar INACTIVE exige plaza y responsable autorizado; ARCHIVED es terminal en la API. Un proyecto no ACTIVE no admite registrar versiones, ambientes ni incidentes nuevos. La lectura histórica permanece. Así cambiar estado no permite tener más proyectos operativos que el límite; una edición de metadata en INACTIVE no lo activa. Los repositorios asociados siguen contando aunque su proyecto deje de estar ACTIVE, evitando eludir su cuota por ese medio.

No se crean filas monthly_usage para una simple consulta. No se reescriben contadores anteriores al cambiar el mes: se selecciona otro periodo. El mes se obtiene del reloj PostgreSQL en UTC y se utiliza una sola vez para comprobar/asignar una nueva reserva. Los contadores negativos y periodos inválidos siguen protegidos por CHECK.

## Protocolo atómico

La autorización SQL dentro de la transacción Prisma toma la fila de organización. Las altas de proyectos, sus reactivaciones, miembros/invitaciones y cambios de plan utilizan el mismo bloqueo. Comprobar capacidad y escribir ocurre antes de liberarlo, no como SELECT/INSERT independientes. Diferentes empresas no comparten ese bloqueo. La futura vinculación GitHub debe llamar `requireCapacity(context,'repositories')` y crear el vínculo dentro de esa misma transacción autorizada.

## Reservas internas, sin dispatch

`QuotasService.reserve` recibe contexto autenticado de OPERATOR y un pipeline_execution_id existente del mismo tenant. Solo admite una ejecución REQUESTED, sin run externo ni inicio; no crea ejecuciones, solicitudes, repositorios ni instalaciones. Bloquea la ejecución, comprueba cuota, crea/actualiza monthly_usage y reserva una plaza en una sola transacción.

La unicidad por ejecución y el bloqueo hacen idempotentes las reservas paralelas. Una reserva existente RESERVED/CONSUMED devuelve el mismo recurso; RELEASED no puede reutilizarse. Para repetir una operación fallida se requerirá otra ejecución legítima en A8.

- Consumir exige evidencia de run GitHub no NULL y estado QUEUED/IN_PROGRESS/COMPLETED. Convierte RESERVED → CONSUMED, decrementa reserved e incrementa consumed una sola vez.
- Liberar solo admite DISPATCH_ERROR sin run externo ni started_at. Convierte RESERVED → RELEASED y decrementa reserved una sola vez. UNKNOWN, un run asignado o una ejecución iniciada no permiten liberar especulativamente.
- Repetir la misma liquidación no duplica consumo/eventos; pasar de un estado final al otro es 409.
- Una reserva conserva su monthly_usage original al liquidarse, incluso si cambió el mes. No se traslada consumo ni se reinicia una cuota histórica.

Estas funciones son preparación contable, no autorización de despliegues, dispatch ni reconciliación. No tienen rutas HTTP. A6/A8 deberán validar aprobación, repositorio, instalación, identidad del commit y aceptación real; no basta con invocar la reserva para afirmar que un workflow empezó. La cuota no sustituye esos permisos. Las futuras operaciones deberán conservar el orden sesión → organización → actor → ejecución → consumo/reserva.

Las pruebas usan exclusivamente grafos y runs sintéticos en bases temporales UUID, con evidencia explícitamente de fixture. La base de desarrollo mantiene GitHub, versiones y ejecuciones vacíos cuando así estaban antes de A5. No se requieren credenciales externas.
