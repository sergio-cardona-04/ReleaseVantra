# Arquitectura y seguridad empresarial — A5

Rama `feat/006-fase-a5`, desde `main` actualizado en `7befd06ed724c58b3029e7d25d2547b866f1e9af` (PR A4 #3). El árbol estaba limpio. Se conservan PostgreSQL 17, Prisma 7, Express 5, TypeScript estricto, Zod y Compose `releasevantra`, con un único servicio PostgreSQL.

## Responsabilidades

Las rutas de `modules/business/business.routes.ts` traducen HTTP, validan UUID/cuerpos/query con Zod estricto, aplican autenticación, capacidades, CSRF y límites de frecuencia. Los servicios de `memberships`, `subscriptions`, `quotas`, `projects`, `versions` e `incidents` contienen las reglas empresariales. La persistencia usa Prisma transaccional, conforme al patrón A4, y `IdentityStore` para las tres nuevas RPC administrativas. No hay controladores con SQL libre ni un repositorio genérico alimentado por nombres del cliente.

`BusinessTransactions` reutiliza `withOrganization`. Dentro de esa misma transacción llama a `public.authorize_business(hash, organizationId, write)`, que revalida sesión vigente, usuario ACTIVE, organización seleccionada y ACTIVE, membresía ACTIVE y suscripción cuando es una escritura. Toma el bloqueo de organización y devuelve exclusivamente ID de membresía, ID de usuario y rol actual. El servicio vuelve a comprobar la capacidad con ese rol. La organización esperada viene del perfil autenticado; la función también la contrasta con la sesión persistida. Un perfil antiguo no concede permisos SQL.

La función no expone `users`, `sessions` ni los helpers de identidad al rol normal. Ejecuta como el propietario NOLOGIN existente, respeta FORCE RLS y deja contexto local a la transacción, que se descarta en commit/rollback. El rol normal continúa haciendo las consultas y escrituras empresariales con sus propias ACL y RLS. Es una ampliación específica del broker, no una conexión administrativa en HTTP.

## RBAC por operación

| Operación                                                                         | ADMIN | DEVELOPER | APPROVER | OPERATOR | AUDITOR |
| --------------------------------------------------------------------------------- | ----- | --------- | -------- | -------- | ------- |
| Leer miembros y datos personales de la empresa                                    | Sí    | No        | No       | No       | Sí      |
| Cambiar roles, revocar/reactivar miembros                                         | Sí    | No        | No       | No       | No      |
| Emitir/listar invitaciones pendientes                                             | Sí    | No        | No       | No       | No      |
| Leer suscripción, historial, cuotas, proyectos, ambientes, versiones e incidentes | Sí    | Sí        | Sí       | Sí       | Sí      |
| Cambiar/suspender/reactivar suscripción                                           | Sí    | No        | No       | No       | No      |
| Administrar proyectos y ambientes                                                 | Sí    | No        | No       | No       | No      |
| Registrar versiones/editar notas permitidas                                       | Sí    | Sí        | No       | No       | No      |
| Registrar/gestionar incidentes                                                    | Sí    | No        | No       | Sí       | No      |
| Reservas internas de ejecuciones, sin endpoints                                   | No    | No        | No       | Sí       | No      |

RN-04 reserva administración empresarial a ADMIN; se adopta la política mínima para proyectos. DEVELOPER registra versiones; OPERATOR gestiona la operación y sus incidentes. No se infieren permisos administrativos del selector de demostración A2. Los permisos preparados de solicitud/aprobación/ejecución conservan su significado, sin habilitar endpoints A6/A8. ADMIN nunca administra otra empresa por su rol.

## Orden de bloqueos

1. Validar sesión y actualizar actividad si corresponde, como en A4.
2. Bloquear la fila de organización con `FOR UPDATE`.
3. Revalidar/bloquear la membresía del actor y comprobar capacidad/suscripción.
4. Bloquear el recurso concreto cuando corresponde: membresía objetivo, suscripción, versión o ejecución.
5. Modificar recursos, contadores e historial y escribir Outbox; confirmar todo junto.

Invitar, aceptar invitaciones, revocar/reactivar miembros, cambiar planes y crear/reactivar proyectos comparten la fila de organización de A4. Las reservas bloquean además la ejecución antes de leer su estado. No se adquieren bloqueos de dos organizaciones ni se usan locks de memoria como garantía de cuotas. Las lecturas empresariales también toman el bloqueo para obtener autorización y consumo coherentes; serializar por empresa es una decisión conservadora local que puede limitar rendimiento. Una optimización futura deberá conservar este protocolo, no eliminarlo por conveniencia.

## Migración y privilegios

La sexta migración `202611300006_business_access` añade funciones y triggers, sin modificar las cinco anteriores ni actualizar filas existentes. Permanecen 26 tablas, 26 enums, 65 FK y 23 tablas FORCE RLS. Prisma no cambia su modelo público.

- `releasevantra_app`: conserva RLS y las ACL A3/A4, sin lectura de users/sessions ni escritura de memberships/subscriptions. Únicamente obtiene EXECUTE sobre `public.authorize_business`; no USAGE del esquema privado identity.
- `releasevantra_auth`: tres RPC nuevas `business_members`, `business_member_change`, `business_subscription_change`, además de las diez A4; sin SELECT/DML de tablas ni EXECUTE de helpers.
- `releasevantra_identity_owner`: NOLOGIN, sin SUPERUSER/BYPASSRLS. Añade lectura de proyectos/repositorios/consumo, UPDATE de columnas status/revoked_at de membresías y plan_id/status/suspended_at de suscripciones, SELECT/INSERT de historial e INSERT de Outbox. El UPDATE(role) acotado ya existía en A4.
- DDL y mantenimiento siguen usando migrator; bootstrap/seed local usan admin fuera de HTTP.

Las funciones SECURITY DEFINER revocan PUBLIC, fijan `search_path=pg_catalog,public,identity,pg_temp`, se transfieren al propietario y solo conceden EXECUTE a la cuenta necesaria. Los permisos CREATE temporales para transferir propiedad se revocan dentro de la misma migración transaccional. No hay SQL dinámico de entradas externas, BYPASSRLS ni relajación de políticas.

Se protege además user_id de membresías, identidad proyecto/código de ambientes, autor/fecha de incidentes y referencias técnicas de incidentes ya vinculados a ejecución. Un incidente manual conserva la compatibilidad SQL A3 para reasignar proyecto/vincular ejecución con validación; la API A5 solo recibe esas referencias al crearlo. Etiqueta/notas/autor/fecha de versiones utilizadas quedan congelados; los triggers anteriores siguen protegiendo SHA/ref/repositorio/proyecto. No se expone DELETE empresarial y no se cambian los privilegios DELETE históricos de A3, cuya prueba RLS continúa vigente.

## Intención de auditoría

Los cambios confirmados A5 escriben Outbox PENDING en la misma transacción: membresía, plan/estado de suscripción, proyecto/ambiente, versión, incidente y reserva/consumo/liberación de cuota. Incluyen UUID, empresa, actor real, recurso, acción, SUCCESS y metadata mínima. El historial de membresías registra rol/estado anterior y posterior; no incluye secretos, cookies, hashes ni payloads HTTP arbitrarios. Las restricciones previas mantienen inmutable la evidencia. No hay worker, publicación DynamoDB ni afirmación de entrega.

Repetir una revocación o rol sin cambios no crea otro evento. Reservar o liquidar la misma ejecución es idempotente y tampoco duplica eventos. Altas con claves únicas duplicadas y operaciones fallidas revierten negocio y Outbox. Un POST nuevo sin identidad de negocio estable, como crear otro incidente manual, representa otra operación; A5 no promete idempotencia HTTP general. Las invitaciones A4 conservan su protocolo existente y no añaden publicación anticipada de A9.

Los PATCH de proyectos, ambientes, versiones e incidentes omiten UPDATE y Outbox si los campos enviados coinciden, después de las validaciones empresariales. Un cambio registra changedFields y valores before/after solo para asignaciones, severidad y activación; el contenido de textos libres no se copia. Los nombres SQL y la lista permitida por recurso se detallan en [trazabilidad de PATCH](projects-versions-incidents.md#patch-sin-cambios-y-trazabilidad). La autorización sigue serializando operaciones de la misma empresa en PostgreSQL; la versión se lee después de bloquear su fila para comparar las notas vigentes.

Errores externos mantienen `{error:{code,message,fields?,restrictions?}}`, sin SQL ni stack. Restricciones de downgrade se parsean contra un contrato cerrado antes de exponer solo recurso/uso/límite. Se conservan cookies, CSRF, cabeceras, body máximo 16 KiB y límites A4; A5 añade 240 lecturas y 90 escrituras por minuto/IP. El limitador de tasa sigue siendo local; cuotas y concurrencia dependen de PostgreSQL y admiten varias réplicas.

Referencias técnicas: [bloqueos explícitos PostgreSQL 17](https://www.postgresql.org/docs/17/explicit-locking.html) y [transacciones Prisma 7](https://docs.prisma.io/docs/orm/v7/prisma-client/queries/transactions). El bloqueo de fila se conserva hasta terminar la transacción; todas las consultas del callback utilizan el cliente transaccional.
