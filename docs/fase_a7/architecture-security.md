# A7 — Arquitectura y seguridad

La API conserva el monolito modular, la identidad A4 y las reglas empresariales A5–A6. A7 añade `modules/github/`, contratos públicos en shared, un cliente REST dedicado y una migración incremental. No cambia el dashboard A2.

## Componentes

| Archivo                | Responsabilidad                                                          |
| ---------------------- | ------------------------------------------------------------------------ |
| `github.config.ts`     | Configuración exclusiva del servidor, RSA y callback permitido           |
| `github.http.ts`       | Transporte HTTPS, versión API, límites, paginación y errores seguros     |
| `github.client.ts`     | JWT, OAuth/PKCE, autoridad, tokens, Git, workflows y YAML                |
| `github.connection.ts` | Intentos OAuth de un uso y vinculación transaccional                     |
| `github.context.ts`    | Lecturas RLS y comprobaciones de revisiones                              |
| `github.service.ts`    | Instalaciones, repositorios, cuotas, workflows, ambientes y verificación |

La dependencia de red puede inyectarse en `createBusinessServices`; las pruebas usan un transporte sintético explícito y nunca sustituyen pruebas externas reales por resultados ficticios de desarrollo. La implementación productiva usa `fetch` de Node; no añade Octokit ni una segunda base de datos. `yaml@2.9.1` analiza documentos YAML 1.2, sin heurísticas por nombre del workflow.

## Protocolo transaccional

1. Una transacción corta revalida sesión, organización activa y capacidad mediante `BusinessTransactions`, `authorize_business` y `withOrganization`.
2. Las consultas GitHub ocurren fuera de toda transacción SQL.
3. Otra transacción revalida la identidad y compara las revisiones de instalación/repositorio/versión. Comprueba proyecto, cuota e integridad y confirma la modificación junto con Outbox.

Las escrituras comparten el bloqueo de organización A5/A6; la verificación bloquea también la versión. Una desvinculación, suspensión, nueva sincronización o revocación de membresía durante la consulta remota evita confirmar una respuesta obsoleta. Conflictos devuelven 409 y requieren reintento completo. No se mantiene el bloqueo de organización mientras GitHub responde.

Los eventos usan el helper empresarial existente, actor real, `status=PENDING` y metadata limitada a identificadores, estados, razones y campos modificados. No contienen JWT, installation tokens, OAuth codes, estados, verificadores PKCE, hashes de sesión ni secretos. Un rollback empresarial revierte modificación y evento. Sincronizaciones con los mismos valores pueden actualizar fecha/revisión/evidencia, pero no generan un evento de cambio. Autorizar, desautorizar y desvincular repetidamente es idempotente.

## Aislamiento y permisos

| Operación                                         | ADMIN | DEVELOPER | APPROVER | OPERATOR | AUDITOR |
| ------------------------------------------------- | ----- | --------- | -------- | -------- | ------- |
| Consultar integración/verificación propia         | Sí    | Sí        | Sí       | Sí       | Sí      |
| Conectar/sincronizar/desvincular                  | Sí    | No        | No       | No       | No      |
| Vincular repositorio/autorizar workflow/ambientes | Sí    | No        | No       | No       | No      |
| Verificar versión                                 | Sí    | Sí        | No       | No       | No      |

El tenant procede de la sesión, nunca del cuerpo HTTP. Recursos ajenos devuelven 404; capacidades insuficientes, 403. Los cuerpos son Zod estrictos. POST y PUT conservan Origin/CSRF A4. El callback GET usa estado de un uso y PKCE, no una cabecera CSRF que GitHub no puede proporcionar. El callback devuelve JSON y no admite destinos de redirección arbitrarios.

## Credenciales y transporte

El JWT RS256 se firma con RSA de al menos 2048 bits; `iss` es el Client ID, `iat=ahora−60s` y `exp=ahora+540s`. Los tokens de instalación se solicitan con Metadata/Contents/Actions de lectura y, para operaciones de un repositorio, `repository_ids` limitado a su ID. Caché exclusivamente en memoria, hasta 256 entradas, renovación con margen de 60 segundos y una promesa compartida por instalación/alcance. Un 401 invalida la caché y permite una sola renovación. No se persisten tokens OAuth o de instalación.

Solo se permiten `https://api.github.com` y, para el intercambio OAuth, el endpoint fijo de `https://github.com`. Las rutas se construyen desde IDs validados; las redirecciones están desactivadas. La paginación construye sus propias páginas y no sigue URLs Link externas. Límite de 100 elementos/página, 20 páginas/2000 elementos, 2 MiB por respuesta y 10 segundos por petición. Una colección incompleta, cambiante o duplicada se rechaza; no se confirma una sincronización parcial. Un GET permite un reintento de conectividad/5xx, salvo espera indicada por GitHub. POST no se reintenta automáticamente. Los errores no incluyen el cuerpo remoto.

Los IDs externos se conservan como BIGINT y strings decimales en JSON, incluidos enteros mayores que 2^53. El parser JSON conserva el texto original del entero antes de validarlo contra BIGINT PostgreSQL. No se convierten IDs grandes a Number.

## Migración incremental

`202612010008_github_integration` añade revisiones, evidencia JSON y el actor GitHub de la vinculación; crea `github_connection_attempts` con FORCE RLS, FK de tenant y privilegios SELECT/INSERT y UPDATE solo de consumo/cifrado para app. No concede DELETE ni acceso al rol HTTP auth. Los intentos almacenan hashes del estado/sesión y un verificador PKCE cifrado con AES-256-GCM y clave derivada del Client Secret; el ciphertext se elimina al consumir el intento. No guardan el código OAuth o tokens. No existe un worker de limpieza A7: los intentos vencidos dejan de ser utilizables por validación de fecha.

Los triggers anteriores permanecen. Un trigger nuevo impide sustituir IDs externos y padre de instalación/repositorio/workflow; una versión con evidencia conserva SHA/ref/proyecto/repositorio. El vínculo repositorio–proyecto conserva el trigger inmutable A3. Resultado: 27 tablas empresariales, 68 FK, 24 tablas con FORCE RLS y ocho migraciones. Las siete originales no se modifican. La suite A7 comprueba además upgrade con datos A6 ya existentes y huella de todas sus columnas previas.

## Fronteras

A7 no despacha workflows, no crea ejecuciones, no reserva cuota operativa, no recibe webhooks y no publica Outbox. A6 sigue tomando decisiones con información persistida; una verificación tiene fecha y no promete que una rama siga en HEAD. A8 debe revalidar estado/acceso/requisitos antes de ejecutar y revisar la autorización adicional Actions write. A9 conserva workers/DynamoDB; A10, la integración completa del dashboard.
