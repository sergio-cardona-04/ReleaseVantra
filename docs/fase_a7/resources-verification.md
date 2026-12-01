# A7 — Recursos y evidencia Git

## Instalaciones y repositorios

La cadena canónica es organización ReleaseVantra → instalación propia de nuestra App → repositorios autorizados → proyecto inmutable. IDs GitHub son BIGINT, nunca el nombre como identidad. En JSON se envían/reciben como strings decimales; IDs internos son UUID.

Instalaciones: ACTIVE permite operaciones; SUSPENDED bloquea y requiere evidencia de recuperación; REMOVED conserva historia y exige reconexión OAuth. Una respuesta App autenticada 404 significa **no accesible** para nuestra App; no permite distinguir con certeza borrado de revocación. Se bloquea conservadoramente, sin afirmar eliminación física. Permisos mínimos ausentes confirmados se tratan como SUSPENDED. Un timeout/5xx/rate limit no cambia el estado.

Repositorios: ACTIVE, INACCESSIBLE y UNLINKED. La lista procede de `/installation/repositories`, no de búsqueda pública; antes de obtener metadata por ID se comprueba pertenencia a esa colección incluso si el repositorio es público. Luego se utiliza token limitado al repositorio. Pérdida confirmada de pertenencia/404 bloquea como INACCESSIBLE; archived/disabled también bloquea. Un 403 no concluyente, 5xx o fallo de red conserva el último estado y devuelve el error. El acceso no se recupera mediante suposiciones por nombre.

ADMIN puede vincular a un proyecto ACTIVE propio con instalación ACTIVE y metadata GitHub real. Reutiliza `requireCapacity` A5 y el bloqueo común de organización: Team 2, Business 8 y Enterprise sin límite comercial, desde `plans`. Cuentan ACTIVE e INACCESSIBLE; UNLINKED libera capacidad, según A5. Archivar un proyecto no libera la cuota de su repositorio.

La unicidad global del ID y el proyecto histórico impide asociar un repositorio a otra empresa/proyecto/instalación o reemplazar silenciosamente el repositorio de un proyecto aun después de UNLINKED. Se puede volver a vincular exactamente el mismo par, con acceso/cuota revalidados. No hay un proceso de transferencia A7: se rechaza 409 y requiere diseño posterior explícito.

La sincronización actualiza nombre, propietario, full_name, rama predeterminada, visibilidad y estado, con `last_sync_at` y revisión. IDs, proyecto e historia permanecen. La misma metadata no produce evento nuevo. La pérdida de acceso bloquea la integración sin borrar workflows, versiones, solicitudes o aprobaciones.

## Workflows y ambientes

La API Actions proporciona IDs/paths/estados. Para comprobar dispatch, se resuelve la rama predeterminada a un SHA y se obtiene el YAML por Contents con `ref=<SHA>` inmutable. Se reconoce `on: workflow_dispatch`, listas y mapas de evento mediante YAML 1.2; se rechazan documentos malformados, claves duplicadas, tags desconocidos, aliases excesivos o archivos grandes. El estado GitHub, la compatibilidad y la autorización local son independientes.

`dispatch_evidence` conserva razón, SHA de rama y fecha. Un archivo no accesible queda incompatible (`FILE_UNAVAILABLE`); rutas no admitidas, `UNSUPPORTED_PATH`; YAML inválido, `INVALID_YAML`; ausencia del evento, `NO_WORKFLOW_DISPATCH`. Un error transitorio aborta la colección sin confirmar cambios parciales. Los workflows ausentes en una colección completa quedan `deleted`, sin borrado físico. La sincronización nunca concede `is_authorized`; conserva decisiones ADMIN anteriores, que no habilitan un workflow incompatible/inactivo.

ADMIN autoriza explícitamente y habilita cada permiso workflow–ambiente. Para habilitar se exige proyecto, instalación, repositorio y ambiente activos, workflow activo/compatible/autorizado y mismo proyecto/tenant. Se conserva el trigger A3 de coherencia. Deshabilitar es idempotente y permite revocar controles aunque el padre esté bloqueado. Estos permisos empresariales no sustituyen GitHub environments.

## Política EXACT_REF_V1

1. Consultar `/repos/{owner}/{repo}/commits/{SHA}` con token autorizado; exigir el mismo SHA completo.
2. Resolver una ref exacta: `refs/heads/...`, `refs/tags/...` o nombre sin prefijo. Un nombre sin prefijo consulta ambas familias; si ambas existen, INVALID/REF_AMBIGUOUS. Otras familias y sintaxis insegura son inválidas.
3. Una rama/tag ligero debe apuntar al commit esperado. Un tag anotado se consulta mediante Git Tags hasta llegar al commit; nunca se confunde SHA del objeto tag con SHA del commit. Más de cinco tags anidados devuelve conflicto y conserva estado previo.
4. Confirmar que el repositorio sigue siendo accesible después de la comprobación, incluso tras un 404 de commit/ref. Revalidar sesión/rol, revisiones y versión en la transacción final.

PENDING significa sin verificación concluida. VERIFIED exige existencia y ref exacta. INVALID solo procede de evidencia concluyente: COMMIT_NOT_FOUND, COMMIT_MISMATCH, REF_INVALID, REF_NOT_FOUND, REF_AMBIGUOUS o REF_COMMIT_MISMATCH. Los 401/403, timeout, conectividad, 429 y 5xx conservan estado/evidencia previos. Una pérdida confirmada de acceso puede bloquear el padre sin invalidar falsamente el commit.

La evidencia contiene política, fecha, ID externo de repositorio, SHA original, ref, SHA resuelto y razón; ningún token o cuerpo remoto. Se registra `version.verify` o `version.invalidate` con Outbox PENDING en la misma transacción. Repetir el resultado semántico no duplica evento; puede renovar fecha/revisión. Un fallo empresarial revierte todo el resultado.

Esta verificación demuestra pertenencia y resolución en un momento concreto, **no firma criptográfica, autor confiable ni permanencia en HEAD**. Una rama puede avanzar; una reverificación puede pasar VERIFIED→INVALID y conservar la identidad histórica. SHA/ref/proyecto/repositorio de versiones con evidencia no se reescriben; snapshots y solicitudes A6 existentes no cambian. A6 sigue exigiendo versión VERIFIED y controles persistidos de integración/workflow/ambiente. A8 debe volver a validar requisitos operativos antes de un futuro dispatch.

## Errores públicos

| Evidencia GitHub                              | Resultado HTTP ReleaseVantra                                                |
| --------------------------------------------- | --------------------------------------------------------------------------- |
| Configuración ausente/insegura                | 503 GITHUB_NOT_CONFIGURED                                                   |
| 401                                           | 403 GITHUB_AUTHENTICATION, con una renovación acotada de installation token |
| 403 sin evidencia de rate limit               | 403 GITHUB_PERMISSION                                                       |
| 404                                           | 404 GITHUB_NOT_ACCESSIBLE; sync puede persistir bloqueo conservador         |
| 403 con rate headers o 429                    | 429 GITHUB_RATE_LIMIT y Retry-After                                         |
| 409/422                                       | 409 GITHUB_UNAVAILABLE                                                      |
| 5xx, respuesta inválida, timeout/conectividad | 503 GITHUB_UNAVAILABLE                                                      |
| Revisión/identidad SQL cambió                 | 409 CONFLICT                                                                |

Fuentes: [workflows](https://docs.github.com/en/rest/actions/workflows), [Contents](https://docs.github.com/en/rest/repos/contents), [commits](https://docs.github.com/en/rest/commits/commits), [Git refs](https://docs.github.com/en/rest/git/refs), [Git tags](https://docs.github.com/en/rest/git/tags), [parser YAML](https://eemeli.org/yaml/).
