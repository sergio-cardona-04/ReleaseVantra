# A7 — Pruebas y evidencias

Fecha de verificación local: 30 de noviembre de 2026, America/Mexico_City. Entorno: Windows/PowerShell, Node 26.10.0, npm 11.19.1 y PostgreSQL local del proyecto. No hubo credenciales GitHub App configuradas ni llamadas reales a GitHub desde las suites.

## Comandos y resultados

| Comando                       | Resultado de esta entrega                                      |
| ----------------------------- | -------------------------------------------------------------- |
| `npm test`                    | 87/87 aprobadas: 37 anteriores y 50 unitarias A7               |
| `npm run db:test`             | 49/49 aprobadas                                                |
| `npm run test:auth`           | 44/44 aprobadas                                                |
| `npm run test:business`       | 84/84 aprobadas                                                |
| `npm run test:approvals`      | 125/125 aprobadas                                              |
| `npm run test:github`         | 53/53 aprobadas: 52 HTTP/PostgreSQL y 1 upgrade con historial  |
| `npm run check`               | Aprobado: formato, ESLint, TypeScript, pruebas básicas y build |
| E2E existentes                | 44/44 aprobadas en Chromium, 2 workers, 1.4 minutos            |
| `npm run db:migrate`          | Solo octava migración aplicada, siete anteriores intactas      |
| `npm run db:migration:status` | Ocho migraciones; esquema actualizado                          |
| `git diff --check`            | Aprobado                                                       |
| Smoke GitHub real             | **No ejecutado: activación externa pendiente**                 |

Resultado final: **486 casos aprobados**, contando cada suite una vez: 87 básicos + 49 PostgreSQL + 44 autenticación + 84 A5 + 125 A6 + 53 A7 + 44 E2E. Los 87 básicos incluyen 50 unitarios A7; A7 añade 103 casos en total con sus 53 integraciones. `npm run check` incluye `npm test`, que no se suma dos veces. Cero fallos en las ejecuciones finales.

El CI remoto A7 no se ha ejecutado: esta entrega continúa local, sin commit/push. La matriz existente conserva Node 24 y Node 26 y añade `test:github`; no incluye secretos o smoke externo. La ejecución local se hizo con Node 26.10.0; no se afirma una ejecución local Node 24.

## Cobertura A7

`tests/github/client.test.ts` utiliza transporte HTTP sintético y claves RSA efímeras generadas durante la prueba. Comprueba firma/claims JWT, configuración insegura, cifrado/autenticación PKCE, precisión de IDs, caché y renovación concurrente, expiración/401, paginación de más de cien repositorios, colecciones incompletas, estados 401/403/404/409/422/429/5xx, Retry-After, timeout, SSRF/redirects, tamaño/respuesta inválida, variantes YAML y resolución de ramas/tags ligeros/anotados/ambiguos/profundos. No incorpora PEM ni credenciales reales.

`tests/github/github.integration.ts` usa HTTP Supertest con cookies/Origin/CSRF y PostgreSQL real. Comprueba:

- Estado OAuth inválido, vencido, repetido, concurrente, de otra sesión, usuario u organización; cambio de organización activa y revocación ADMIN durante la espera remota.
- Autoridad personal y organizacional, App incorrecta, propietario distinto, suspensión, membresía pendiente/miembro sin administración y claim global concurrente.
- Repeticiones idempotentes y ausencia de secretos en Outbox/respuestas/intentos consumidos.
- Cinco roles, visibilidad propia, 404 de recursos ajenos y ausencia de llamadas remotas después de rechazos RBAC/RLS.
- Metadata y pertenencia de repositorio, cuotas Team/Business/Enterprise desde plans, última plaza concurrente en proyectos distintos, liberación/revinculación y proyecto/identidad histórica inmutable.
- Renombrado/propietario/default branch/visibilidad, acceso perdido/recuperado, permisos remotos retirados incluso con token cacheado, suspensión/eliminación conservadora y desvinculación concurrente.
- Workflows reales del transporte controlado, YAML, autorización ADMIN separada, deshabilitado/eliminado/incompatible, repetición sin evento y ambientes del mismo proyecto.
- Verificación legítima ADMIN/DEVELOPER; negativos concluyentes frente a fallos temporales, conservación de evidencia, cambio de nombre durante la consulta, concurrencia de verificaciones y rollback tras insertar Outbox.
- Flujo A7→A6: recursos persistidos y verificados habilitan una solicitud real en la base temporal; cambios posteriores conservan el snapshot y el SHA histórico.
- RLS/privilegios de intentos OAuth y serialización BIGINT mayor de 2^53.

`tests/github/migration.integration.ts` crea otra base temporal exclusiva, aplica SQL A1–A6, inserta seed e historial sintético, calcula huella de todas las columnas originales y aplica A7. Exige igualdad del conteo/huella, nuevas columnas predeterminadas, tabla de intentos vacía y FORCE RLS. Elimina exclusivamente su propia base UUID tras verificar propietario.

El runner conserva el mecanismo de aislamiento A3: nombres `releasevantra_test_<UUID>`, URLs loopback comprobadas, roles HTTP app/auth, migrador separado y limpieza con comprobación de propietario. Todas las suites que generan Prisma se ejecutan secuencialmente. Los fixtures solo se insertan en estas bases descartables.

## Preservación de desarrollo

Antes: siete migraciones, 26 tablas empresariales y 55 registros. Después de aplicar A7: ocho migraciones, 27 tablas y los mismos 55 registros; `github_connection_attempts` vacía. La huella SHA-256 de las columnas originales, con filas/tablas ordenadas, es idéntica:

```text
234f40ec3afc2c7c332d7cf10717e5c2cd59cbc3c2c648710b140e1e5802badc
```

Las columnas nuevas tienen sus defaults/null; no se borró, reseedeó ni reinicializó desarrollo. El esquema nuevo se aplicó solo después de comprobar la actualización con historial aislado. El Compose y su volumen permanecen; las siete migraciones históricas no tienen diferencias frente a main. La comprobación local de secretos no encontró coincidencias con los diez valores privados del entorno en los archivos publicables revisados.

## Validación externa y límites

Las pruebas PostgreSQL son reales; las respuestas GitHub de las suites son sintéticas y están identificadas como tales. No se verificaron instalaciones, repositorios ni commits externos reales. El procedimiento opcional y sus requisitos están en [GitHub App](github-app.md); requiere intervención manual legítima y no forma parte del CI normal.

Al preparar el trabajo, el puerto 3000 estaba ocupado por un túnel SSH del usuario, que no se detuvo. Para E2E se empleó la configuración local ignorada `.local/playwright.a6.config.ts`, que hereda los mismos tests y cambia únicamente API/proxy a 3001; web usa 5173. El comando ejecutado fue:

```bash
npm run test:e2e -- --workers=2 --config=.local/playwright.a6.config.ts
```

CI conserva `npm run test:e2e` con los puertos normales en su entorno aislado. El perfil local no se publica ni se alteran los tests visuales/funcionales originales.
