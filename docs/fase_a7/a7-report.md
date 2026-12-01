# Informe técnico A7 — GitHub App y evidencia Git

Fecha: 30 de noviembre de 2026, America/Mexico_City. Estado: implementación local terminada y verificaciones A1–A7 aprobadas, lista para revisión. **La validación externa con una App real permanece pendiente.**

## 1. Repositorio y rama

Trabajo exclusivo en `feat/008-fase-a7`, creada desde `main`/`origin/main` en `dd8bbb36d8bd1f34c239a489c0dbaffb2a320787`. A6 ya estaba fusionada mediante PR #4. El CI de main [46569710531](https://github.com/sergio-cardona-04/ReleaseVantra/actions/runs/46569710531) se comprobó con Node 24/26 SUCCESS al preparar A7. Se conservó la rama previa con nombre `feat/008-fase-7a`; no se reutilizó ni eliminó. No hay commits, pushes o merges A7.

## 2. Implementación

Integración backend de App, conexión segura, descubrimiento/vínculo y sincronización de repositorios, workflows, autorización/ambientes y verificación SHA/ref. Los datos productivos proceden exclusivamente de GitHub REST autenticado; los recursos sintéticos se limitan a bases y transportes de prueba aislados.

## 3. Arquitectura

Cliente modular y servicios empresariales separados; configuración/transporte/cliente OAuth/Git/conexión/servicio/contexto. Inyección de transporte para pruebas; sin Octokit, Redis o base adicional. Se conserva el monolito y el contexto empresarial A4–A6. Detalles en [arquitectura](architecture-security.md).

## 4. App y permisos

Metadata, Contents y Actions de lectura. Members de organización solo lectura se justifica para demostrar propietario organizacional mediante membresía activa ADMIN. Sin esa comprobación se rechaza la conexión. No se solicitaron permisos externos de escritura; registro/instalación manuales en [guía de App](github-app.md).

## 5. Secretos

Configuración exclusiva del backend, PEM por entorno o ruta privada fuera del checkout, validación RSA/callback/host, ejemplos sin valores secretos. OAuth/installation tokens no se guardan en PostgreSQL ni llegan al cliente/Outbox/logs. Verificador PKCE temporal cifrado y eliminado al consumir; estado/sesión se guardan como hashes. Rotación documentada; no se creó ni publicó ninguna clave real.

## 6. JWT y tokens

RS256, Client ID issuer, margen iat de −60s y expiración +540s. Installation tokens con permisos reducidos de lectura, alcance al repositorio cuando corresponde, caché en memoria y renovación de una sola ejecución concurrente; 401 invalida y permite una renovación acotada. Ningún token funciona como sesión A4.

## 7. OAuth y vinculación

Authorization code user-to-server, PKCE S256, estado aleatorio de un uso/diez minutos, ligado a sesión/usuario/membresía/tenant/propósito. Se consume antes de la red y se revalida ADMIN y vencimiento al confirmar. Callback GET devuelve solo JSON seguro.

## 8. Instalaciones ajenas

Se contrastan usuario autenticado, lista de instalaciones accesibles, instalación JWT de nuestra App, account ID/tipo y autoridad suficiente. Propietario personal exacto u org admin activo confirmado; poder leer un repositorio no basta. La unicidad global rechaza claims de otro tenant y carreras. No hay transferencia mediante PATCH.

## 9. Repositorios y cuotas

Pertenencia confirmada por `/installation/repositories` y consulta por ID, sin búsqueda pública. Proyecto ACTIVE propio, instalación ACTIVE, quota `plans`/A5: Team 2, Business 8, Enterprise sin límite. Confirmación serializada; INACCESSIBLE cuenta y UNLINKED libera. Histórico proyecto/repositorio/instalación no se traslada ni reemplaza.

## 10. Sincronización

Nombre, propietario, full_name, rama, visibilidad y estado con ID estable. Pérdida confirmada bloquea sin borrar historia; 404 se describe como no accesible, sin inventar certeza de borrado. Errores temporales conservan estado. Una sincronización idéntica renueva fecha/revisión, sin evento adicional.

## 11. Workflows

Descubrimiento Actions y YAML Contents en SHA inmutable de rama predeterminada. YAML 1.2 verifica el evento workflow_dispatch y conserva evidencia/razón. IDs/paths no se inventan. Descubrimiento no autoriza; ADMIN decide explícitamente. Incompatibles, deshabilitados y eliminados bloquean nuevas solicitudes aunque conserven una autorización previa.

## 12. Ambientes

Permisos explícitos por workflow/ambiente, mismo proyecto/tenant, padres activos y workflow autorizado/compatible. Conserva trigger A3. Deshabilitar o repetir una decisión no duplica eventos. Lectura paginada; estos controles no sustituyen GitHub environments.

## 13. Commits

EXACT_REF_V1 exige existencia del SHA y resolución exacta de rama/tag. Tags anotados se pelan hasta commit, con profundidad acotada; nombres ambiguos se rechazan. Evidencia mínima, fecha y revisión; un rename concurrente aborta y evita INVALID por una ruta antigua. No se afirma verificación de firma criptográfica.

## 14. Estados y errores

Instalación ACTIVE/SUSPENDED/REMOVED, repositorio ACTIVE/INACCESSIBLE/UNLINKED, versión PENDING/VERIFIED/INVALID. Solo evidencia negativa concluyente invalida. 401/403/404/409/422/429/5xx, timeout y conectividad se distinguen con mensajes seguros y Retry-After cuando procede. Detalles en [recursos y errores](resources-verification.md).

## 15. Transacciones y concurrencia

Autorización SQL corta → GitHub sin locks SQL → confirmación con revalidación/revisiones/cuota y Outbox. El bloqueo común A5 coordina las escrituras; la versión tiene control adicional. Revocación, desvinculación y carreras impiden confirmar resultados obsoletos.

## 16. PostgreSQL y migraciones

Octava migración `202612010008_github_integration`: revisiones/evidencia, actor GitHub, intentos OAuth con RLS y protección de identidades. Las siete previas intactas. Upgrade desde A6 con historial probado; aplicada después a desarrollo. Resultado local: 27 tablas, 68 FK y 24 FORCE RLS. Misma huella de columnas originales y 55 registros, sin fixtures ni borrado/reseed de desarrollo. Esquema actualizado.

## 17. RLS/RBAC

Roles HTTP app/auth sin BYPASSRLS, organización de sesión y authorize_business, mismos controles A4–A6. ADMIN gestiona; ADMIN/DEVELOPER verifican; cinco roles consultan lo propio. La nueva tabla no concede DELETE y limita UPDATE a consumo/ciphertext; consultas HTTP no exponen sus filas.

## 18. Outbox

Vincular/sincronizar/desvincular instalaciones y repositorios, sincronizar/autorizar workflows, permisos y resultado de versión registran eventos PENDING atómicos con metadata permitida. Sin secretos; repetición semántica no duplica; rollback empresarial confirma cero eventos nuevos.

## 19. API

Veinte endpoints A7 documentados en [API y ejemplos](api.md), integrados con la identidad/CSRF existente. Contratos shared con UUID internos y IDs GitHub decimales string. No se conectaron pantallas empresariales ni modificó frontend A2.

## 20. Pruebas exactas

Resultados y comandos en [pruebas](testing.md). Las ejecuciones finales aprobaron **486 casos**, contando cada suite una sola vez:

| Suite                   | Aprobadas                                       |
| ----------------------- | ----------------------------------------------- |
| Básicas (`npm test`)    | 87/87: 37 previas + 50 unitarias A7             |
| PostgreSQL A3           | 49/49                                           |
| Autenticación A4        | 44/44                                           |
| Negocio A5              | 84/84                                           |
| Aprobaciones A6         | 125/125                                         |
| Integración A7          | 53/53: 52 HTTP/PostgreSQL + 1 upgrade histórico |
| E2E Chromium existentes | 44/44                                           |

`npm run check` aprobó formato, ESLint, TypeScript, las 87 básicas y build. E2E usó dos workers y API/proxy en 3001 mediante perfil local ignorado para conservar el proceso ajeno de 3000; mismos tests existentes. Las pruebas SQL/E2E eliminaron exclusivamente sus bases temporales propias. La huella final de desarrollo conservó los 55 registros originales. No hubo fallos en las ejecuciones finales.

## 21. Regresión A1–A6

Sin cambios en lógica de políticas, snapshots o decisiones A6. A5 mantiene sus endpoints e idempotencia; su PATCH de notas ajusta la proyección de tipos para que el nuevo JSON nullable no amplíe el tipo de actualización Prisma. El flujo integrado A7→A6 preserva snapshots ante cambios posteriores. Las pruebas anteriores conservan sus casos; solo el inventario SQL A3 actualiza los conteos del esquema.

## 22. CI local y remoto

Local Node 26.10.0: formato, ESLint, TypeScript, 87 pruebas básicas y build aprobados mediante `npm run check`. CI preparado para Node 24/26 y `test:github`, independiente de credenciales GitHub reales. Main/A6 tiene CI remoto aprobado según el run enlazado; estos cambios A7 no están publicados y no tienen CI remoto ejecutado. Node 24 se conserva en la matriz remota; no se afirma una ejecución local de A7 con esa versión. No se modifica configuración remota.

## 23. Pendientes manuales

Registrar App, generar/guardar secretos fuera de Git, seleccionar permisos, configurar callback/proxy del mismo origen, instalar en cuenta legítima y completar OAuth ADMIN. La guía incluye rotación y lectura de respuestas por HTTP. No se necesitan secretos para ejecutar suites aisladas.

## 24. Pruebas externas reales

Smoke opcional preparado en `npm run test:github:real`, fuera del CI y protegido por flag explícito. **No ejecutado** por falta de configuración App/instalación legítima. No se verificaron instalaciones, repositorios ni commits reales externos ni se presentaron mocks como prueba externa.

## 25. Limitaciones

Sin dispatch, ejecuciones HTTP, reservas operativas, webhooks, workers, publicación Outbox/DynamoDB, AWS, inteligencia de riesgo, pagos o emails. Sin limpieza automática de intentos OAuth; quedan inutilizables al vencer. Colecciones remotas limitadas a 2000 y respuestas 2 MiB; se rechazan completos los casos que excedan esos límites. Dashboard empresarial pendiente de A10.

## 26. Preparación para A8

A8 puede consumir identidades persistidas, permisos y evidencia temporal; debe revalidar requisitos antes de ejecutar, implementar webhooks/conciliación y pedir Actions write con autorización adicional explícita. A7 no promete operabilidad perpetua por una verificación pasada ni implementa esas funciones anticipadamente.
