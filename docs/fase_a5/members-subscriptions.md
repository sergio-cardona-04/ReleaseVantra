# Miembros, suscripciones y reglas comerciales — A5

## Miembros

ADMIN y AUDITOR pueden listar/consultar únicamente miembros de la organización activa. El broker hace el join limitado con users y devuelve nombre, correo, rol, estado y fechas, sin hashes ni sesiones. Los demás roles no reciben datos personales de otros miembros. ADMIN utiliza las invitaciones A4 existentes para incorporar usuarios; no hay otro mecanismo de alta.

MembershipsService.list valida la salida del broker con esquemas Zod estrictos separados. Miembros: id, user_id, role, status, joined_at, revoked_at, first_name, last_name, email y user_status. Invitaciones pendientes, solo para ADMIN: id, email, role, status=PENDING, expires_at y created_at. Se validan UUID, correo, enums, fechas ISO con offset/microsegundos y total entero no negativo seguro; la respuesta conserva items/total/page/limit. Campos adicionales o estructuras inválidas provocan un error interno genérico sin devolver datos del broker. ADMIN/AUDITOR mantienen los permisos previos; AUDITOR no consulta invitaciones.

Cambiar rol exige membresía ACTIVE. Revocar conserva usuario global, otras empresas y referencias históricas; una solicitud posterior pierde acceso a esa empresa. Reactivar solo admite REVOKED, usuario global ACTIVE y una plaza disponible. No modifica joined_at ni borra revoked_at: este conserva la última revocación y Outbox conserva cada transición. Invitar/aceptar no reactiva una membresía previa. No se permiten traslados entre empresas, cambio de usuario ni eliminación física mediante API.

Para revocar/degradar un ADMIN se exige otro ADMIN ACTIVE cuyo usuario también esté ACTIVE. El bloqueo común por organización permanece hasta commit; dos administradores que intentan revocarse o degradarse simultáneamente no dejan cero administradores. La operación que pierde autorización se rechaza. Reactivación e invitaciones compiten por las mismas plazas, sin contadores paralelos.

Al perder un responsable su membresía/rol no se sobrescribe la referencia técnica anterior. Los detalles de proyectos e incidentes indican respectivamente `responsibleNeedsReassignment` y `assignedNeedsReassignment`. ADMIN debe elegir un responsable válido o desasignar; reactivar un proyecto comprueba de nuevo el responsable. Los históricos conservan autor/relaciones.

## Catálogo y suscripción

SQL `plans` es la fuente de verdad. Team: US$0, 5 usuarios, 2 proyectos, 2 repositorios, 30 ejecuciones/mes. Business: US$29, 15/8/8/150. Enterprise: US$199 y los cuatro límites NULL. Beneficios avanzados se leen del catálogo; NULL elimina cuota comercial y no límites técnicos o de seguridad.

Consulta devuelve la suscripción, plan y beneficios, inicio, periodo, estado, consumo y `simulated:true`. El historial se consulta por separado y paginado. No hay cobros, pasarela, factura, renovación bancaria ni modificación de los periodos para fingir pagos.

ADMIN puede cambiar plan si la suscripción está ACTIVE. La RPC bloquea empresa y suscripción, consulta consumo vigente y rechaza cualquier plan destino incompatible con usuarios/plazas pendientes, proyectos ACTIVE, repositorios no UNLINKED y ejecuciones consumidas + reservadas del mes UTC. El error 409 QUOTA_EXCEEDED incluye exclusivamente las restricciones excedidas. Cambiar al mismo plan es 409, sin historial ni evento nuevo.

El plan aprobado RSUB-08 permite conservar recursos al bajar y bloquear altas; el prompt específico A5 pide la política conservadora de rechazar downgrades incompatibles. Se adopta esa instrucción más restrictiva: no se modifica ni borra un recurso para forzar el cambio. No se altera ningún contrato relacional esencial. Si el negocio desea permitir sobreuso heredado posteriormente, deberá autorizarse y probarse como otra política explícita.

Cada cambio confirmado agrega `subscription_changes` con plan previo/nuevo, tipo UPGRADE/DOWNGRADE, actor, fecha y motivo opcional. A5 no cambia los precios canónicos; el orden de precio determina la dirección entre los tres planes vigentes. Los triggers impiden UPDATE/DELETE del historial. Dos cambios simultáneos se serializan y el plan previo del segundo coincide con el resultado del primero.

## Suspender y recuperar

ADMIN propio: ACTIVE → SUSPENDED y SUSPENDED → ACTIVE. Suspender registra suspended_at y movimiento SUSPEND; reactivar requiere el plan canónico habilitado, limpia suspended_at y registra REACTIVATE. No altera el estado de usuarios, membresías u organización.

RSUB-09: una suscripción suspendida permite lecturas y gestión de sesión; bloquea cambios empresariales ordinarios, invitaciones, aceptación de plazas, cambio de plan, nuevas reservas y consumo operativo. La reactivación administrativa permanece disponible. La liberación interna de una reserva que nunca llegó a ejecutarse es una excepción de mantenimiento contable: no concede capacidad nueva ni se expone por HTTP. No hay reconciliación operativa de pipelines en A5.

Suspender una organización es distinto: A4 la excluye de la selección y bloquea sus módulos. No se añade un superadministrador global ni una ruta para administrar empresas ajenas. Revocar membresía solo afecta a su titular en esa empresa.
