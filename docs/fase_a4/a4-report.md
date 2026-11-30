# Informe de implementación — Fase A4

Fecha: 2026-11-29. Rama `feat/005-fase-a4`, ya seleccionada por el usuario al iniciar. Árbol inicialmente limpio, sin diferencia respecto a main en `2cbfe19`. Se comprobó que main contiene `0b67757` y el merge A3 aprobado. No se hicieron commits, pushes, merges ni resets en A4.

## 1. Resumen

Registro real y atómico de cuenta/organización/ADMIN/suscripción/sesión, login/logout, cookies, CSRF, organizaciones autorizadas, rol vigente por membresía, invitaciones de un uso y cuota mínima concurrente de usuarios. Se conectaron las pantallas de acceso y una página /account, conservando los mocks empresariales y el diseño A2. No se inicia A5.

## 2. Archivos

```text
apps/api/
  prisma/migrations/202611290005_identity_access/migration.sql
  src/config/auth.ts
  src/modules/identity/
    errors.ts
    http-security.ts
    identity.routes.ts
    identity-service.ts
    identity-store.ts
    rbac.ts
    tokens.ts
    validation.ts
  tests/auth/
    security.test.ts
    identity.integration.ts
  vitest.identity.config.ts
apps/web/src/
  components/auth-frame.tsx
  components/auth-provider.tsx
  lib/auth-context.ts
  lib/identity.ts
  pages/account.tsx
  pages/auth.tsx                       # Conectado, estilo conservado
packages/shared/src/index.ts          # Contratos públicos de identidad
tests/e2e/a4-auth.spec.ts
docs/fase_a4/
  architecture-security.md
  invitations-rbac.md
  api.md
  local-environment.md
  a4-report.md
```

También se actualizan composición/cierre de API, errores, scripts de roles/conexiones/pruebas, ejemplos de entorno, manifiestos/scripts, tsconfig, rutas/providers/indicaciones de acceso, Referrer-Policy, configuración Playwright, tres pruebas de acceso A2, CI, README, CHANGELOG y documentación general. No hay cambios en migraciones 1–4, documentos históricos A1–A3, landing, React Bits, CSS, mocks o módulos empresariales.

## 3. Autenticación

El primer paso de registro solo conserva datos en memoria del flujo. Confirmar organización/plan ejecuta una RPC SQL atómica que incluye usuario, ADMIN, suscripción y nueva sesión. Una cuenta autenticada puede crear otra organización sin duplicar su usuario. Los conflictos revierten todos los registros, comprobado con email/slug duplicados y plan inactivo.

Login verifica Argon2id, estado ACTIVE y hash vigente antes de emitir token nuevo. Sesiones persisten únicamente hash/usuario/organización opcional/timestamps. Logout revoca el registro antes de eliminar cookies. Perfil y permisos se consultan en cada solicitud; no hay JWT, login GitHub ni almacenamiento de sesión en localStorage/sessionStorage.

## 4. Contraseñas

@node-rs/argon2 existente: Argon2id, 19456 KiB, dos pasadas, paralelismo uno y salt aleatorio. Registro de 12–128 caracteres con confirmación, login con límite 128, sin truncar o recortar contraseñas ni reglas arbitrarias de composición. Hash dummy equivalente para usuario inexistente y errores genéricos; no se promete tiempo perfectamente constante. Hashes y contraseñas no se devuelven o registran.

email_verified_at no se modifica: no existe transporte de correo y ninguna dirección se presenta como verificada por registrarse. La recuperación no tiene endpoint que prometa éxito; la pantalla indica la indisponibilidad. Verificación/recuperación reales siguen pendientes de un transporte seguro.

## 5. Cookies y CSRF

Tokens opacos de 256 bits, SHA-256 en SQL, cookies HttpOnly/SameSite=Lax/Path=/ sin Domain. Secure y prefijo __Host- en HTTPS; HTTP solo en loopback fuera de producción. Producción exige origen HTTPS y no admite Secure=false. Se rechaza mezclar esquemas de origen o confiar en proxies indiscriminadamente.

CSRF HMAC vinculado a cookie de sesión/anónima, Origin exacto y tipo JSON para mutaciones, incluso login/registro anónimos. Límite de 16 KiB, validación estricta, cabeceras seguras y no-store. Referrer-Policy también en frontend protege rutas con invitación. Vigencia absoluta predeterminada siete días, inactividad ocho horas y actualización de actividad hasta una vez por minuto.

## 6. RBAC

Cinco roles por organización. Todas las membresías activas pueden leer organización autorizada; solo ADMIN emite invitaciones. Los guards validan contexto/capacidad en el servidor; la función de emisión vuelve a comprobar ADMIN en SQL. Las capacidades de versiones, solicitudes, aprobaciones y ejecución solo quedan definidas para fases posteriores, sin endpoints nuevos de esos módulos.

Los cinco roles tienen pruebas de lectura permitida e invitaciones permitidas/denegadas. Manipular rol en body/header/selector visual no cambia permisos. Crear otra organización concede ADMIN únicamente en la nueva empresa, no en empresas ajenas.

## 7. Multi-tenancy

El broker obtiene organizaciones propias desde una sesión válida y políticas específicas del propietario NOLOGIN. La conexión normal conserva RLS y no puede leer users/sessions ni escribir identidad empresarial. withOrganization se utiliza en GET /api/organizations/:id después de autenticar; vuelve a comprobar membresía/organización dentro de la transacción. Los contextos locales se limpian al devolver conexiones al pool, también bajo errores. Revocación/suspensión y roles modificados se reconocen en la siguiente solicitud.

## 8. Invitaciones

Token aleatorio, solo hash en SQL, vencimiento 48 horas, enlace mostrado una vez al ADMIN para entrega privada manual. Preview no consume. Aceptación verifica token/estado/caducidad/email, exige sesión de la cuenta existente y utiliza el rol de la invitación. Todo se confirma junto con membresía/usuario nuevo/sesión; se rota la sesión existente.

Plazas = miembros ACTIVE + invitaciones PENDING no vencidas. Emisión/aceptación serializadas por organización, orden de bloqueos uniforme y UNIQUE parcial por email. Las pruebas concurrentes dejan como máximo cinco plazas Team y una sola aceptación/membresía. Enterprise conserva max_users NULL. No se implementa motor general de cuotas ni cambios de plan.

## 9. PostgreSQL

Quinta migración incremental aplicada localmente con migrate deploy. Se conservan exactamente las cuatro anteriores. Sin tablas/columnas nuevas; catálogo público verificado: 26 tablas, 26 enums, 65 FK, 37 CHECK, 116 índices y 23 tablas FORCE RLS con 26 políticas (23 previas + 3 específicas del broker).

releasevantra_auth solo ejecuta RPC controladas; releasevantra_identity_owner es NOLOGIN sin SUPERUSER/BYPASSRLS. Ninguna es cuenta administrativa. El migrador conserva mantenimiento de funciones. Se revoca escritura normal de organizaciones/membresías/suscripciones/invitaciones a releasevantra_app. Helpers privados, PUBLIC revocado y privilegios predeterminados cerrados. No hay contraseñas en SQL. El rol de autenticación es una frontera confiable del backend, no una defensa ante robo de esa credencial; se explican alcance y mitigaciones en arquitectura-seguridad.

UUID del onboarding se generan dentro de las RPC con gen_random_uuid para mantener la operación SQL atómica; no se aceptan IDs internos elegidos por el navegador. Prisma conserva su esquema público y generación existente; funciones/RLS/índice parcial se gestionan mediante SQL explícito.

Se comparó el contenido de las 26 tablas antes y después de migrar: **los 55 registros de negocio existentes permanecieron idénticos**, incluyendo Astera/FaroWare. Sin seed sobre desarrollo durante esta validación, reset, db push ni eliminación de contenedores/volúmenes. Solo se limpian bases temporales nuevas creadas por cada runner.

## 10. Frontend

Conectados /register, /register/organization, /login, /invite/:token y /account: envío/error/validación, prevención de doble envío, confirmación real, sesión tras recarga, selector autorizado, invitación ADMIN y logout. Precios/planes vienen del catálogo SQL. El flujo de registro descarta credenciales al abandonarse/recargarse.

/forgot-password informa que no envía correos. /invite/demo conserva un ejemplo explícito sin membresía. /app sigue siendo demostración sin acciones de negocio reales y ofrece enlace separado a la sesión. No se rediseñan landing, navegación/animaciones, tarjetas ni layout empresarial; el pie de acceso solo diferencia identidad real de módulos en demostración.

## 11. Pruebas

| Verificación                               | Resultado                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| npm test                                   | 22 aprobadas: 14 anteriores + 8 de seguridad/configuración                                       |
| npm run db:test                            | 49 aprobadas contra PostgreSQL real, cinco migraciones desde cero y seed idempotente             |
| npm run test:auth                          | 44 aprobadas, HTTP real con cookies y SQL aislado                                                |
| npm run test:e2e -- --workers=2            | 44 aprobadas en Chromium (36 anteriores adaptadas en acceso + 8 A4), API/web compiladas, 1,2 min |
| npm run check                              | Aprobado: formato, ESLint, tipos, 22 pruebas y compilaciones                                     |
| Migración local y comparación de contenido | Cinco migraciones, 26 tablas y 55 filas conservadas                                              |
| Comparación con HEAD                       | Migraciones A3, docs A1–A3, landing/React Bits/CSS sin cambios                                   |

Conteo final comprobado: **159 pruebas** (22 + 49 + 44 + 44). Las integraciones/E2E utilizan bases temporales propias y credenciales efímeras. No usan AWS, correo ni GitHub App. Unitarias/salud no conectan PostgreSQL. Se ejecutó localmente Node 26; no se afirma ejecución local en Node 24.

Errores de implementación/verificación resueltos: adaptación de tipos estrictos de headers Supertest y campo opcional; orden uniforme de bloqueos entre sesión/organización/invitación; test de campo readonly corregido; API en watch se reiniciaba al generar Prisma y las E2E ahora usan artefactos compilados; una aserción buscaba alert cuando la disponibilidad se presenta correctamente como note. La suite completa posterior aprobó 44/44 sin relajar timeouts o controles de seguridad. No se borró desarrollo para corregir fallos.

Verificación adicional: `npm run db:migration:status` confirma las cinco migraciones aplicadas; PostgreSQL permanece healthy. Se compararon 162 archivos publicables con los diez valores secretos locales generados, sin coincidencias exactas. `.env` y variantes reales permanecen ignorados; esa comparación no certifica secretos desconocidos o cambios futuros. `git diff --check` aprobado.

## 12. Seguridad comprobada

Sin cookie/manipulada/caducada/revocada: 401. CSRF/origen hostil y permisos: 403. Empresa ajena: 404. Entradas inválidas: 422; JSON/tamaño/tipo, límites 429 y mensajes sin SQL probados. Cookie Secure real bajo configuración HTTPS, proxy falso denegado, cuenta deshabilitada, cambio de rol en sesión, contextos de pool limpios y denegación de SQL directo a identidades/DDL/helpers comprobados.

Se prueban rollback, email/slug duplicados, ADMIN inicial, suscripciones, cuenta existente sin toma de control por invitación, rol falsificado, cuota reducida, expiración/revocación y aceptaciones concurrentes. La seguridad no se deduce solo de mostrar pantallas; hay consultas SQL y HTTP reales independientes del navegador.

## 13. CI

Workflow extendido en la matriz Node 24/26 para preparar nuevas cuentas y ejecutar test:auth, conservando persistencia y E2E aisladas. Cambios locales no publicados; **no se ejecutó CI remoto para A4** ni se realizó push. La ejecución verde A3 no se presenta como evidencia de A4. Dependencias del stack no se actualizaron ni se agregaron servicios.

## 14. Pendientes y limitaciones

Email de verificación/recuperación y requisitos de producción (TLS público/RDS, gestión de secretos, protección de borde/distribuida, supervisión) pendientes. Limitador en memoria para instancia local, sin garantía distribuida. Usuarios no verificados no demuestran propiedad de un buzón; resolver verificación y direcciones pre-registradas antes de producción. La distribución de invitaciones debe ser privada.

Sin gestión completa de miembros, cambios de plan, cuotas de proyectos/repositorios/ejecuciones, CRUD empresarial, versiones, solicitudes/aprobaciones operativas, GitHub App/webhooks/dispatch, Release Intelligence, workers, DynamoDB, AWS ni PaaS. Se conserva el modelo preparado para esas fases. No se afirma que A4 certifique el SaaS en producción o las evidencias docentes desplegadas.

## 15. Preparación para A5

Reutilizables: perfil tipado, sesiones/cookies/CSRF, guards/capacidades, broker de identidad, contexto Prisma/RLS y protocolo de bloqueo de organización para plazas de usuarios. Las operaciones futuras de miembros/planes deberán conservar ese protocolo, el mínimo privilegio y la integridad histórica A3. **No se inicia A5.**
