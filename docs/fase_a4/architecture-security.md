# Arquitectura y seguridad de identidad — A4

A4 añade identidad funcional sobre las 26 tablas existentes. No conecta los módulos mock de proyectos, solicitudes, ejecuciones o estadísticas; no inicia A5 ni servicios externos.

## Flujo de confianza

Cookie opaca → hash SHA-256 → sesión vigente/usuario ACTIVE → membresías y organizaciones ACTIVE → rol actual → guard de capacidad → transacción Prisma con withOrganization → consulta empresarial. El servidor decide el contexto; body, query, headers y selectores de demostración no son pruebas de autorización.

GET /api/auth/me reconsulta PostgreSQL en cada solicitud. No se guardan roles en sessions ni se reutiliza un rol del login. Si la organización seleccionada se suspende o su membresía deja de estar ACTIVE, activeOrganization pasa a null en el perfil y los endpoints empresariales responden 403; la identidad puede seleccionar otra organización autorizada. Una cuenta suspendida/deshabilitada pierde acceso a su sesión.

GET /api/organizations/:id demuestra el uso real de withOrganization después de validar sesión y membresía. Revalida membresía/organización dentro de la transacción normal. Las escrituras administrativas de invitaciones también revalidan ADMIN en SQL. RLS conserva contexto local transaccional, sin contaminar conexiones al hacer commit o rollback.

## Separación PostgreSQL

Migración incremental `202611290005_identity_access`, sin modificar las cuatro de A3. Mantiene 26 tablas, 23 tablas FORCE RLS, 65 FK y sus restricciones históricas/proyecto. Añade esquema privado identity, funciones, ACL, tres políticas SELECT específicas del broker y un índice parcial de invitaciones pendientes por empresa/email. No agrega columnas ni tablas: se reutilizan timestamps de sessions. Prisma sigue describiendo el mismo modelo público; funciones, políticas e índice parcial requieren SQL versionado.

| Cuenta                        | Función                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| releasevantra_admin           | Bootstrap/roles/seed local; nunca HTTP                                                                  |
| releasevantra_migrator        | DDL y migraciones; hereda el rol propietario de funciones para mantenerlas                              |
| releasevantra_app             | Conexión normal Prisma, RLS; identidad empresarial solo lectura. Sin users/sessions ni acceso al broker |
| releasevantra_auth            | LOGIN HTTP dedicado, sin SELECT/DML de tablas; solo USAGE y EXECUTE sobre diez RPC de identidad         |
| releasevantra_identity_owner  | NOLOGIN, sin SUPERUSER/BYPASSRLS, propietario de funciones con permisos de tablas acotados              |
| releasevantra_permission_test | Prueba GRANT/REVOKE heredada de A3                                                                      |

Se revoca INSERT/UPDATE/DELETE a releasevantra_app en organizations, memberships, subscriptions y organization_invitations: estas operaciones pasan por el broker. Los demás permisos empresariales preparados en A3 se conservan, sin exponer endpoints fuera de A4.

Las funciones públicas del broker son credentials, profile, login, logout, activate, register, create_organization, issue_invitation, preview_invitation y accept_invitation. Los helpers no tienen EXECUTE para el rol HTTP. Se revoca PUBLIC y se fijan privilegios predeterminados privados; definición, revocación y transferencia de propiedad ocurren en una transacción. Search_path contiene únicamente esquemas confiables, con pg_temp al final. Sin SQL dinámico de entradas del cliente.

El propietario NOLOGIN respeta FORCE RLS. Sus tres políticas SELECT adicionales permiten leer membresías/organizaciones del usuario obtenido de una sesión válida y una invitación por hash secreto. El rol HTTP no puede consultar tablas ni utilizar esas políticas directamente. Cada RPC utiliza una transacción SQL y contexto local. Bootstrap crea roles/secretos fuera de migraciones y es reproducible en pruebas/CI.

## Modelo de amenazas y límites del broker

La cuenta empresarial no puede leer credenciales, crear usuarios ni alterar membresías por SQL ordinario. El verificador de contraseñas necesita obtener un hash por email mediante credentials; el hash solo llega al servicio de autenticación interno, nunca a HTTP. Después de Argon2id, login comprueba de nuevo usuario activo y que el hash no cambió antes de emitir sesión.

El proceso backend y la credencial del broker son una frontera confiable: quien comprometa esa credencial puede invocar operaciones de autenticación. Las funciones no convierten una credencial SQL robada en segura. Mantenerla fuera del navegador, logs y Git; limitar red y adoptar gestión de secretos/TLS en infraestructura futura. Tampoco RLS sustituye defensa contra SQL injection: no usar SQL arbitrario ni confiar en un UUID de organización elegido por el navegador. El administrador del clúster y el migrador pueden cambiar controles; no son cuentas HTTP.

## Registro y contraseñas

El navegador mantiene los datos de registro únicamente en el provider de /register. Al abandonar el flujo o recargar se descartan; nada se almacena en localStorage/sessionStorage. El primer paso no escribe en SQL. La confirmación ejecuta una RPC que crea usuario, organización, ADMIN, suscripción y sesión en una transacción. Conflictos de email/slug/plan revierten todo. Crear otra organización exige una sesión válida, conserva el usuario y crea ADMIN solo en el nuevo espacio.

Emails normalizados por Zod y PostgreSQL. Contraseña de registro entre 12 y 128 caracteres, confirmación coincidente, sin reglas artificiales de composición ni truncamiento; login admite hasta 128 para validar credenciales existentes. Argon2id de @node-rs/argon2: memoria 19456 KiB, dos pasadas, paralelismo uno y salt aleatorio. Se guarda exclusivamente el hash. Para usuario inexistente se verifica un hash dummy con el mismo coste, con respuesta genérica equivalente; no se promete tiempo perfectamente constante.

email_verified_at permanece NULL: ni crear una cuenta ni distribuir manualmente una invitación prueba posesión de un buzón. El MVP local permite identidad no verificada pero no la utiliza para añadir membresías sin invitación y, si la cuenta existe, exige autenticarse. Antes de producción es necesario un canal de verificación real y un procedimiento para direcciones pre-registradas y recuperación. No se afirma que se haya enviado correo.

## Sesiones, cookies y CSRF

Token aleatorio de 32 bytes (256 bits), base64url de 43 caracteres; SQL guarda SHA-256, no el original. Caducidad absoluta predeterminada de siete días (configurable de 60 a 604800 segundos), inactividad máxima de ocho horas y actualización de last_seen_at como máximo una vez por minuto. PostgreSQL comprueba expiración, revocación, usuario ACTIVE y límite absoluto en cada uso. Cambiar de organización actualiza solo una sesión autorizada. Login y aceptación de invitación emiten token nuevo; aceptar con cuenta existente revoca la sesión anterior. Logout revoca SQL antes de borrar cookies. No hay JWT ni limpieza automática de registros históricos.

Cookies: HttpOnly, SameSite=Lax, Path=/ y sin Domain. Bajo HTTPS son Secure y usan __Host-rv_session / __Host-rv_csrf; en HTTP exclusivamente local fuera de producción, rv_session / rv_csrf. Producción requiere orígenes HTTPS explícitos, rechaza Secure=false y solicitudes HTTP. No se mezclan orígenes HTTP/HTTPS para una misma política. Trust proxy desactivado por defecto; solo loopback configurable, sin confiar indiscriminadamente en X-Forwarded-*.

GET /auth/csrf devuelve HMAC-SHA-256 vinculado al token de sesión o a una cookie anónima HttpOnly aleatoria (una hora). No requiere clave estática. Todas las mutaciones verifican Origin exacto y X-CSRF-Token en comparación segura, además de application/json. Se protege también register/login/preview anónimos. Renovar sesión invalida el CSRF anterior. Sin CORS abierto; el navegador usa mismo origen mediante proxy. JSON con límite de 16 KiB, validación Zod estricta, errores sin detalles SQL, respuestas no-store y cabeceras nosniff, DENY, CSP restrictiva de API y Referrer-Policy:no-referrer. Frontend también aplica no-referrer para rutas con invitación.

## Abuso y producción

Límites por proceso: login 30/IP/15 min y 10/email/15 min; registro 5/IP/hora; organizaciones 10/IP/hora; invitaciones 30/IP/hora; aceptación 20/IP/15 min; preview 60/IP/15 min. Catálogo y CSRF 120/IP/min. Mapa con expiración y máximo 5000 claves; respuestas 429. Direcciones de email usadas en claves de límite se hashean. No se registran cuerpos, cookies, contraseñas, tokens, hashes ni enlaces.

Limitador en memoria para una instancia local: reiniciar pierde contadores y no garantiza control distribuido. Producción necesitará protección de borde/volumétrica, TLS, verificación de email, transporte de recuperación, supervisión y política de sesiones. No se agregan Redis, AWS ni proveedores externos en A4. El multiplicador E2E solo se admite con NODE_ENV=test y dos URLs loopback de la misma base temporal UUID; no cambia autorización, RLS ni cookies y se rechaza en producción.

Referencias: [PostgreSQL SECURITY DEFINER](https://www.postgresql.org/docs/17/sql-createfunction.html), [OWASP sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) y [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
