# Uso local y pruebas — A4

Requiere Node/npm del repositorio, Docker con el PostgreSQL de A3 y la rama feat/005-fase-a4. No hay contenedores nuevos: todo permanece en Compose `releasevantra`.

## Preparación

Desde raíz, en un entorno nuevo:

```bash
npm ci
npm run db:init
npm run db:up
npm run db:prepare
npm run db:migrate
npm run db:seed
npm run dev
```

Si ya existe .env, omitir db:init. Si el volumen contiene los seeders, no hace falta repetir seed para usar A4. db:prepare añade IDENTITY_DB_PASSWORD y AUTH_DATABASE_URL aleatorios faltantes sin imprimirlos, crea la cuenta releasevantra_auth y el rol propietario NOLOGIN, y conserva las cuentas anteriores. db:migrate aplica la quinta migración incremental, sin reset ni db push. Build/dev/test generan Prisma explícitamente, sin conectar al generar.

La API local carga selectivamente DATABASE_URL y AUTH_DATABASE_URL desde el .env raíz solo en development; no importa las credenciales administrativas/migración al entorno HTTP. Las variables del proceso/apps/api/.env prevalecen. En test y producción no existe esa carga implícita. Producción exige ambas URLs con las cuentas esperadas y origen HTTPS explícito; no usar el secreto de administración para HTTP.

Para inspección, backup/restauración y operación del proyecto, se conservan los [comandos A3](../fase_a3/local-environment.md). No se reinicializan tablas ni se eliminan contenedores/volúmenes para A4. La migración no altera filas existentes; si el índice de invitaciones pendientes detectara duplicados en otra instalación, resolver el conflicto explícitamente sin borrar historial ni modificar una migración aplicada.

## Configuración HTTP

| Variable             | Valor local / política                                                |
| -------------------- | --------------------------------------------------------------------- |
| DATABASE_URL         | releasevantra_app; generada en raíz                                   |
| AUTH_DATABASE_URL    | releasevantra_auth; generada en raíz                                  |
| IDENTITY_DB_PASSWORD | Solo bootstrap local; jamás VITE_* ni frontend                        |
| AUTH_ORIGINS         | http://127.0.0.1:5173,http://localhost:5173                           |
| AUTH_COOKIE_SECURE   | false exclusivamente HTTP loopback fuera de producción; true en HTTPS |
| AUTH_SESSION_SECONDS | 604800; rango 60–604800                                               |
| AUTH_TRUST_PROXY     | false; loopback solo para un proxy confiable configurado              |

No combinar HTTP/HTTPS en AUTH_ORIGINS; sin paths, credenciales ni comodines. Para HTTPS configurar AUTH_COOKIE_SECURE=true y orígenes HTTPS exactos. El backend se comunica con el navegador a través del proxy /api de Vite. RDS/TLS/gestión de secretos de infraestructura se configurarán en tarea B, usando las mismas funciones/roles sin superusuario HTTP.

## Flujos disponibles

Registro en /register → /register/organization; confirmar organización/plan realiza el alta real. Recargar el segundo paso descarta los datos temporales y pide empezar de nuevo, sin alta parcial. Login en /login → /account. Allí se recupera la sesión al recargar, se selecciona una organización propia, se crea otra organización y ADMIN puede emitir un enlace privado de invitación. Cerrar sesión revoca SQL. Empleados llegan por /invite/:token; cuenta existente requiere su contraseña, cuenta nueva completa sus datos. El enlace se consume una vez.

Los usuarios ficticios de A3 conservan su contraseña local en SEED_DEMO_PASSWORD del .env ignorado. No copiarla al README, capturas ni mensajes. Los correos no están verificados. /forgot-password declara que no se envían correos ni se restablecen credenciales. /app conserva mocks y selectores de demostración, separados de /account; cambiar su rol visual no afecta permisos reales.

## Verificación reproducible

```bash
npm run check
npm run db:test
npm run test:auth
npm run test:e2e -- --workers=2
npm run db:migration:status
```

- check: formato, lint, tipos, unitarias/HTTP sin base y compilaciones.
- db:test: las 49 regresiones de integridad A3 con las cinco migraciones desde cero.
- test:auth: integración HTTP con cookies, RLS, cuentas SQL y concurrencia sobre PostgreSQL real.
- test:e2e: compila shared/API/web y ejecuta Chromium contra API compilada y preview de Vite en 3000/5173, sin watchers ni reutilizar servidores ajenos.

Cada suite de integración/E2E crea una base releasevantra_test_<UUID>, aplica migraciones y la elimina exclusivamente al terminar esa invocación, verificando nombre y propietario. No se ejecutan fixtures sobre releasevantra ni se elimina su volumen. Los tests E2E crean credenciales efímeras propias y no dependen de correo, AWS ni GitHub.

A4_E2E_MODE=1, establecido solo por el runner, amplía límites de tasa para muchas pruebas desde la misma IP. El servidor exige NODE_ENV=test y ambas conexiones loopback a la misma base temporal UUID; en producción o una base de desarrollo se rechaza. No desactiva sesiones, CSRF, RBAC ni RLS. Los tests HTTP negativos de rate limiting usan límites normales.

Reportes/trazas se guardan en directorios ignorados y pueden contener cuerpos/tokens de cuentas efímeras: mantenerlos privados. La API compilada evita los reinicios que ocurrían al generar Prisma durante pruebas con tsx --watch. No ejecutar builds que reemplacen dist simultáneamente con una suite E2E.

CI conserva Node 24/26, prepara el mismo PostgreSQL/roles y ejecuta check, db:test, test:auth y las E2E aisladas. Modificar el workflow local no equivale a ejecutarlo remotamente: requiere publicación autorizada posteriormente. No se realiza commit/push ni se configura AWS en esta fase.
