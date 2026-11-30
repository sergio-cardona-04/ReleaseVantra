# Invitaciones y RBAC — A4

Cada membresía asigna un rol en una sola organización. ADMIN no es un superusuario global; crear una organización siendo usuario autenticado únicamente crea ADMIN en el nuevo espacio. Sesión y rol se consultan en PostgreSQL para cada operación.

## Capacidades

| Rol       | Lectura de organización propia | Emitir invitaciones | Capacidades preparadas para fases posteriores |
| --------- | ------------------------------ | ------------------- | --------------------------------------------- |
| ADMIN     | Sí                             | Sí                  | Administrar miembros/configuración            |
| DEVELOPER | Sí                             | No                  | Registrar versiones y solicitudes             |
| APPROVER  | Sí                             | No                  | Decidir solicitudes                           |
| OPERATOR  | Sí                             | No                  | Iniciar ejecuciones                           |
| AUDITOR   | Sí                             | No                  | Solo consulta                                 |

La matriz está en modules/identity/rbac.ts. requireCapability exige autenticación, organización activa y capacidad; roles/capacidades desconocidos se deniegan. Solo organization.read e invitation.create se aplican a endpoints empresariales A4; los permisos futuros no crean endpoints ficticios. Toda cuenta autenticada puede gestionar su sesión, consultar sus organizaciones y crear otra organización, independientemente de su rol en las anteriores.

El perfil puede contener ADMIN en una organización y AUDITOR en otra. Activar una organización exige membresía ACTIVE y organización ACTIVE. Los IDs y selectores visuales no otorgan acceso. El selector de roles de la demostración /app no modifica ninguna sesión ni llama a operaciones de identidad.

## Emisión

POST /api/organizations/:id/invitations exige sesión, CSRF y ADMIN en la organización activa exacta. PostgreSQL revalida esa membresía, bloquea la organización y consulta la suscripción/plan canónicos. Rechaza membresía previa, duplicado pendiente o falta de plazas. Genera un token aleatorio de 32 bytes en backend y guarda solo SHA-256, estado PENDING y vencimiento de 48 horas.

La respuesta muestra invitationUrl una sola vez al ADMIN para distribución privada manual. No se envía correo ni se conserva el enlace original en SQL. No compartirlo públicamente, registrarlo en logs ni enviarlo a terceros. La pantalla /invite/:token consulta un preview sin consumirlo, únicamente con el token válido; todos los estados no disponibles usan respuesta genérica. Referrer-Policy:no-referrer evita propagar la URL a otras navegaciones/recursos.

## Aceptación y concurrencia

Una cuenta nueva debe aportar datos válidos y el mismo email de la invitación. Si el email ya existe, debe iniciar sesión en esa cuenta: el enlace solo no cambia sus credenciales ni le asigna membresía. Cuenta distinta, estado inválido, expiración, membresía previa o cuota incompatible se rechazan. No se acepta un rol del receptor; el INSERT utiliza el rol de la invitación bloqueada. No se reactiva automáticamente una membresía revocada.

La RPC realiza en una transacción: validación de sesión si existe, bloqueo de organización, bloqueo/revalidación de invitación, validación de plazas/cuenta, usuario nuevo si corresponde, membresía, consumo ACCEPTED y nueva sesión. Si falla cualquier paso, también se revierte el usuario nuevo y el token sigue sin consumirse. La sesión anterior de una cuenta existente se revoca al emitir la nueva.

Orden de bloqueos común: sesión cuando requiere actualizar actividad → organización → invitación/membresía. Se evita tomar la sesión después de la organización al aceptar, para no invertir el orden de emisión. Dos aceptaciones simultáneas dejan exactamente una membresía y una aceptación; la segunda recibe 404.

## Plazas de usuarios

La consulta de capacidad toma max_users de plans mediante la suscripción ACTIVE. Plazas ocupadas = membresías ACTIVE + invitaciones PENDING no vencidas. Emitir reserva una plaza adicional; aceptar convierte una reserva en miembro, sin sumar una plaza adicional. Expiradas/revocadas/aceptadas no reservan. Team mantiene 5, Business 15 y Enterprise NULL sin cuota comercial. Los límites no se duplican en constantes de servicios ni se cambian los seeders.

Todas las emisiones/aceptaciones de una organización usan el mismo bloqueo de fila, por lo que comprobación e INSERT son coherentes frente a concurrencia. Un índice único parcial impide dos invitaciones PENDING para el mismo email/empresa. Antes de emitir, el broker marca EXPIRED las vencidas de esa empresa, permitiendo reinvitar sin eliminar historial. Aceptar también revalida capacidad si el plan cambió desde la emisión. Las futuras operaciones de miembros/planes de A5 deberán participar del mismo protocolo de bloqueo; no se presenta como motor completo de cuotas. No se controlan proyectos, repositorios ni ejecuciones en A4.
