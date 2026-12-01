# A7 — API HTTP

Prefijo `/api`; cookies A4 y organización activa obligatorias. Todos los cuerpos son estrictos: IDs internos UUID; IDs externos GitHub strings decimales positivos dentro de BIGINT. Fechas ISO 8601. Las listas locales aceptan `page` y `limit` conforme A5 (20 por defecto, máximo 100) y devuelven `{items,total,page,limit}`. Las mutaciones sin datos reciben `{}`. POST/PUT requieren Origin permitido y `X-CSRF-Token` obtenido por GET `/api/auth/csrf`. El callback OAuth GET valida estado/PKCE en vez de esa cabecera.

| Método | Ruta                                                | Capacidad/roles                   | Entrada / respuesta                                                 |
| ------ | --------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------- |
| POST   | `/github/connect/start`                             | github.manage / ADMIN             | `{installationId}` → `{authorizationUrl,installationUrl,expiresIn}` |
| GET    | `/github/connect/callback`                          | ADMIN                             | query `{code,state}` → instalación propia                           |
| GET    | `/github/installations`                             | github.read / cinco roles         | lista paginada                                                      |
| GET    | `/github/installations/:id`                         | cinco roles                       | instalación                                                         |
| POST   | `/github/installations/:id/sync`                    | ADMIN                             | `{}` → instalación                                                  |
| POST   | `/github/installations/:id/unlink`                  | ADMIN                             | `{}` → instalación REMOVED                                          |
| GET    | `/github/installations/:id/repositories`            | cinco roles                       | colección remota completa `{items,total}`                           |
| GET    | `/github/repositories`                              | cinco roles                       | lista local paginada                                                |
| GET    | `/projects/:id/github-repository`                   | cinco roles                       | `{repository: objeto o null}`                                       |
| POST   | `/projects/:id/github-repository`                   | ADMIN                             | `{installationId: UUID,repositoryId: decimal}` → repositorio        |
| POST   | `/github/repositories/:id/sync`                     | ADMIN                             | `{}` → repositorio                                                  |
| POST   | `/github/repositories/:id/unlink`                   | ADMIN                             | `{}` → repositorio UNLINKED                                         |
| GET    | `/github/repositories/:id/workflows`                | cinco roles                       | lista local paginada                                                |
| POST   | `/github/repositories/:id/workflows/sync`           | ADMIN                             | `{}` → `{synchronized: número}`                                     |
| POST   | `/github/workflows/:id/authorize`                   | ADMIN                             | `{}` → workflow                                                     |
| POST   | `/github/workflows/:id/deauthorize`                 | ADMIN                             | `{}` → workflow                                                     |
| GET    | `/github/workflows/:id/environments`                | cinco roles                       | permisos paginados                                                  |
| PUT    | `/github/workflows/:id/environments/:environmentId` | ADMIN                             | `{isEnabled: boolean}` → permiso                                    |
| POST   | `/versions/:id/verify`                              | version.verify / ADMIN, DEVELOPER | `{}` → versión con estado/evidencia                                 |
| GET    | `/versions/:id/verification`                        | version.read / cinco roles        | `{id,verification_status,verification_evidence}`                    |

Las mutaciones A7 anteriores responden 200, incluidas vinculaciones/PUT nuevas, y los errores conservan `{error:{code,message}}`. Sesión ausente: 401; rol: 403; recurso ajeno: 404; datos inválidos: 422; conflicto/cuota: 409. [Errores GitHub](resources-verification.md) distinguen rate limit, acceso y fallos temporales. No se exponen intentos OAuth, tokens, clave, verificadores o hashes mediante rutas de consulta.

Los contratos `GitHubInstallationResource`, `GitHubRepositoryResource`, `GitHubWorkflowResource`, `WorkflowEnvironmentPermissionResource` y `GitHubVerificationResource` se exportan en `@releasevantra/shared`. Respuestas de recursos usan campos snake_case como las APIs empresariales previas; las entradas usan camelCase. Los IDs externos de instalación/cuenta/repositorio/workflow/actor GitHub son strings.

## Secuencia manual segura desde el navegador

Después de iniciar sesión y activar tu empresa en `/account`, usa la consola del mismo origen local autorizado. Ejecuta solo con tus IDs reales. No pegues cookies, tokens de GitHub o claves en la consola.

```js
async function change(method, path, body = {}) {
  const csrf = await fetch('/api/auth/csrf').then((r) => r.json());
  const response = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.csrfToken },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message ?? 'Operación rechazada');
  return result;
}

// Primero instala manualmente la App en GitHub siguiendo github-app.md.
const connection = await change('POST', '/github/connect/start', {
  installationId: 'ID_DECIMAL_REAL_DE_LA_INSTALACION',
});
location.assign(connection.authorizationUrl);
```

GitHub vuelve al callback, que devuelve JSON de la instalación. Regresa al mismo origen, consulta `GET /api/github/installations`, después `/api/github/installations/<UUID>/repositories`. Usa IDs reales de esas respuestas:

```js
// Volver a definir change si se recargó la página.
await change('POST', '/projects/<PROJECT_UUID>/github-repository', {
  installationId: '<INSTALLATION_UUID_LOCAL>',
  repositoryId: '<REPOSITORY_ID_DECIMAL_GITHUB>',
});
await change('POST', '/github/repositories/<REPOSITORY_UUID_LOCAL>/workflows/sync');
// Consultar workflows, revisar evidencia y autorizar solo el elegido.
await change('POST', '/github/workflows/<WORKFLOW_UUID>/authorize');
await change('PUT', '/github/workflows/<WORKFLOW_UUID>/environments/<ENVIRONMENT_UUID>', {
  isEnabled: true,
});
await change('POST', '/versions/<VERSION_UUID>/verify');
```

La versión debe haberse creado mediante A5 con SHA completo/ref reales y el repositorio vinculado. Consultar la verificación antes de usarla en A6. No existe endpoint A7 para dispatch, ejecuciones, tokens o reserva operativa.
