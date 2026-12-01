# Políticas, solicitudes y snapshots — A6

## Políticas vigentes

ADMIN configura ambiente propio de proyecto activo. Crear requiere ambiente activo; activar revalida ambiente/proyecto y configuración. No se cambia ambiente, empresa, autor o creación. Editar ajustes no modifica snapshots anteriores. Desactivar conserva historial y puede hacerse sin borrar recursos. PATCH y activación/desactivación idénticos no actualizan filas ni duplican Outbox.

Una sola política activa por ambiente, garantizada con índice único parcial. Crear/activar una segunda produce 409; nunca se desactiva otra automáticamente. La consulta de condiciones retorna policy:null cuando no existe activa; el envío devuelve 404 controlado. Una configuración inactiva no autoriza solicitudes.

Campos: requiredApprovals entero 0–2147483647, preventSelfApproval siempre true, requireOperator boolean, riskThreshold NULL o entero 0–100, blockHighRisk boolean. isActive se decide al crear o mediante activar/desactivar. Riesgo configurado exige risk_intelligence y automated_risk_policies del plan canónico, sin duplicar constantes comerciales. No se exige tener ya todos los futuros aprobadores para configurar una política; los votos válidos siguen siendo obligatorios para completar la solicitud.

Coherencia A6: requiredApprovals=0 exige riskThreshold=NULL y blockHighRisk=false. La combinación de cero y cualquier condición de riesgo, incluido el umbral 0, se rechaza explícitamente con 409 CONFLICT tanto al crear (incluso inactiva) como al editar o activar. PATCH valida el resultado completo de combinar los campos enviados con la fila persistida; no basta con validar el fragmento recibido. Una actualización atómica puede pasar de cero sin riesgo a uno con riesgo, o de uno con riesgo a cero limpiando ambas condiciones.

Las políticas históricas incoherentes siguen siendo consultables y pueden desactivarse. No pueden activarse, ni siquiera mediante una activación repetida si ya estaban activas, ni aceptar PATCH que deje la incoherencia. ADMIN puede repararlas explícitamente aumentando requiredApprovals o limpiando todas las condiciones de riesgo. El envío vuelve a validar la política vigente y rechaza una histórica incoherente antes de crear la solicitud o su Outbox. No se reparan datos automáticamente ni se reescriben snapshots anteriores. Esta corrección no requiere cambios SQL.

## Envío y dependencias

Solo DEVELOPER envía. BusinessTransactions revalida sesión, organización, rol y suscripción activa. En una transacción se comprueban proyecto/ambiente activos y relacionados, versión del proyecto VERIFIED y con identidad Git local válida, repositorio de esa versión/proyecto e instalación ACTIVE, workflow del mismo repositorio con github_state=active, autorizado y supports_dispatch, permiso workflow/ambiente existente y habilitado, y política vigente válida.

SHA/ref provienen exclusivamente de la versión canónica bloqueada. No hay campos autoritativos del cliente para actor, empresa, folio, estado, fechas, SHA, ref, conteos o snapshot. A6 no cambia PENDING a VERIFIED ni consulta GitHub. Los recursos reales y verificación remota dependen de A7: la base de desarrollo no recibe instalaciones/workflows/commits ficticios. En ausencia de ellos, la API devuelve 404/409; el flujo completo se prueba con fixtures explícitos en bases temporales.

## Folios e idempotencia

El bloqueo PostgreSQL de la organización tomado por authorize_business permanece hasta commit. Bajo ese bloqueo, MAX(request_number)+1 queda protegido frente a múltiples procesos; la unicidad organización/folio es la segunda garantía. Una empresa inicia en 1 independientemente de otras. Agotamiento del rango Int produce conflicto.

Un rollback no consume folio: se revierte la fila y el siguiente cálculo ve el máximo confirmado. No se promete una numeración perpetuamente sin huecos ante intervenciones administrativas o datos históricos. No hay contador Node ni dependencia externa.

POST exige idempotencyKey UUID. El índice incluye organización y membresía solicitante, por lo que otras empresas/actores pueden usar el mismo UUID. La misma clave y exactamente los mismos recursos/título/justificación normalizados devuelven el recurso existente con 201, incluso si luego quedó terminal, sin otra fila/folio/evento. Contenido distinto produce 409. La comparación usa las columnas históricas inmutables, sin hashes ni cuerpos HTTP guardados aparte. El cliente genera una clave por operación y la conserva al reintentar; una clave nueva representa otra solicitud legítima. Revocaciones, capacidades y suscripción se revalidan también en el reintento.

## Snapshot

required_approvals_snapshot se copia de la política. policy_snapshot schemaVersion=1 contiene policyId, policyUpdatedAt ISO, requiredApprovals, preventSelfApproval=true, requireOperator, riskThreshold, blockHighRisk, workflowPermissionId y verificationStatus=VERIFIED. Los identificadores de proyecto/ambiente/versión/workflow, SHA/ref, solicitante, folio y submitted_at están congelados en columnas. El snapshot se construye desde una única lectura de política en la misma transacción y bajo el bloqueo común de organización.

Cambiar la política de dos a tres votos afecta solicitudes nuevas; las existentes conservan dos. Se conserva el trigger protect_request_snapshot A3 y se complementa la protección de título/justificación/clave/created_at. No existe PATCH de solicitud ni decisión.

## Operador, riesgo y permisos futuros

requireOperator se preserva y no convierte un voto de APPROVER en operación. APPROVED registra autorización empresarial y nunca crea pipeline_executions, reservas, consumo o runs. A8 deberá volver a validar operador vigente, suscripción/cuotas, proyecto/ambiente, repositorio/instalación, workflow, permiso y verificación antes de cualquier dispatch.

Revocar un permiso después del envío bloquea solicitudes nuevas; no reescribe snapshots ni invalida votos históricos en A6. Una solicitud ya aprobada no constituye autorización para ejecutar con un permiso revocado. La revalidación operativa corresponde a A8 y aquí se documenta como obligación, no como función implementada.

No se calcula riesgo. Si el snapshot exige umbral o bloqueo de riesgo alto, la aprobación final requiere beneficio del plan y evidencia inmutable existente para esa solicitud, evaluada entre su envío y el momento actual, con versión de algoritmo identificada. Se elige la más reciente por evaluated_at/id. Falta de evidencia, policy_action=BLOCK, score superior al umbral o HIGH/CRITICAL con blockHighRisk bloquean la transición con 409 y revierten el voto final. Las pruebas de evidencia válida/bloqueante son fixtures sintéticos explícitos. No hay productor, endpoint de evaluación ni motor de Release Intelligence A6; desarrollo carece de evidencia real.

Una política explícita con requiredApprovals=0 y sin condiciones de riesgo aprueba en la misma transacción de envío después de validar recursos. Se crean eventos submit y approve; nunca una ejecución. Este comportamiento conserva las configuraciones DEVELOPMENT existentes. Cero con riesgo obligatorio se rechaza como configuración incoherente, porque A6 no produce evaluaciones para una solicitud nueva dentro de esa transacción. Una política ausente nunca activa la aprobación automática.
