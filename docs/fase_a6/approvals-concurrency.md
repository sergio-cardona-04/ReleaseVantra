# Decisiones, estados y concurrencia — A6

## Máquina de estados

| Desde                           | Hacia     | Condición                                                                                             |
| ------------------------------- | --------- | ----------------------------------------------------------------------------------------------------- |
| PENDING_APPROVAL                | APPROVED  | Votos suficientes del snapshot y riesgo satisfecho, o cero explícito sin riesgo obligatorio al enviar |
| PENDING_APPROVAL                | REJECTED  | Un APPROVER ajeno rechaza con comentario de 10–2000                                                   |
| PENDING_APPROVAL                | CANCELLED | Solicitante autorizado cancela con motivo permitido                                                   |
| APPROVED / REJECTED / CANCELLED | Ninguno   | Terminales para A6                                                                                    |

La primera aprobación permanece pendiente si faltan votos. decided_at se fija en servidor al alcanzar un terminal y no cambia posteriormente. APPROVED no implica ejecución ni COMPLETED. Un rechazo cierra inmediatamente, conservando votos anteriores: decisión conservadora explícita ante la ausencia actual del PDF original.

## Decisiones inmutables e idempotencia

Solo APPROVER ACTIVE decide. El servicio rechaza explícitamente autoaprobación y autorrechazo, incluso si el solicitante cambió de DEVELOPER a APPROVER. check_approval_identity A3 permanece intacto; la unicidad solicitud/membresía evita contar dos veces y protect_approval_history impide UPDATE/DELETE. No existen endpoints para editarlas o borrarlas.

Bajo bloqueo de solicitud: comprobar solicitante, buscar voto existente, comparar decisión/comentario, exigir pendiente si es nuevo, validar snapshot, calcular conteo y riesgo, insertar voto, emitir Outbox, cambiar estado si corresponde y confirmar. El reintento idéntico devuelve el mismo voto y estado actual sin inserciones/eventos, incluso si el recurso ya es terminal. Un comentario o decisión diferente da 409, nunca reemplaza evidencia. Las decisiones nuevas sobre terminales dan 409.

El conteo usa decisiones APPROVED persistidas y el requiredApprovals congelado; no consulta el requisito actualizado de la política ni borra votos de miembros revocados posteriormente. Una revocación impide votos futuros y mantiene la evidencia válidamente confirmada antes de ella.

## Cancelación

Solo el solicitante con capacidad vigente puede cancelar su pendiente; ADMIN no adquiere esa capacidad automáticamente. reason es un código cerrado: SUPERSEDED, INCORRECT_REQUEST o NO_LONGER_NEEDED. El motivo seguro se registra en Outbox junto al recurso, actor real, created_at y estado anterior/nuevo. No se añaden columnas de cancelación ni se guarda un texto arbitrario en auditoría. Si está terminal se responde 409; no se borra ni reabre.

## Orden de bloqueos

Sesión/actividad A4 → fila de organización FOR UPDATE → membresía vigente FOR SHARE → versión FOR UPDATE para enviar o solicitud FOR UPDATE para decidir/cancelar. La política se lee bajo el bloqueo organizacional común; edición, activación, cambios de plan/roles y revocaciones A4/A5 participan del mismo protocolo. El guard SQL de nuevas decisiones vuelve a bloquear su solicitud. No se adquiere un mutex en memoria ni se bloquean dos organizaciones.

La organización serializa conservadoramente operaciones empresariales y folios entre réplicas. La versión bloqueada impide competir con edición de notas/identidad antes del envío; las FK y triggers previos mantienen consistencia. Una optimización futura deberá preservar autorización, snapshots y este orden.

## Carreras verificadas

| Carrera                           | Garantía                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------- |
| Dos aprobadores / requisito 2     | Dos votos distintos y APPROVED                                                   |
| Doble clic de un aprobador        | Mismo voto y un solo evento                                                      |
| Aprobación final vs rechazo       | Solo un terminal gana; el otro recibe 409; nunca APPROVED con rechazo confirmado |
| Cancelación vs aprobación final   | Una transición terminal y cero/una decisión coherente                            |
| Política cambia mientras se envía | Snapshot completo anterior o nuevo, sin mezclar valores                          |
| Revocación mientras se decide     | Decide antes de revocar o se deniega; posteriores denegadas                      |
| Envíos distintos concurrentes     | Folios únicos consecutivos en la empresa                                         |
| Reintentos de envío concurrentes  | Mismo recurso/folio, sin duplicar evento                                         |
| Rollback tras Outbox              | Sin cambio empresarial ni evidencia parcial                                      |

Un voto parcial seguido de rechazo puede conservar ambas decisiones y terminar REJECTED; con requisito 1, la aprobación final o el rechazo ganan el bloqueo, y el perdedor no inserta decisión. Es el resultado serializado, no prioridad artificial por instante de llegada HTTP.
