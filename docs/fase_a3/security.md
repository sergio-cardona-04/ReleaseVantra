# Seguridad y aislamiento de persistencia — A3

## Roles PostgreSQL

| Cuenta                        | Uso                                                    | Privilegios                                                                 |
| ----------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| releasevantra_admin           | Inicialización, roles, respaldo y seed local confiable | Superusuario local; jamás credencial de API                                 |
| releasevantra_migrator        | Migraciones y shadow                                   | Propietario, DDL; sin SUPERUSER, BYPASSRLS, CREATEDB ni CREATEROLE          |
| releasevantra_app             | Futuro acceso empresarial                              | CONNECT/USAGE, DML limitado y RLS; sin propiedad, DDL ni cambio al migrador |
| releasevantra_permission_test | Prueba real GRANT/REVOKE                               | CONNECT/USAGE; sin acceso a tablas por defecto                              |

Los tres roles separados tienen LOGIN y secretos locales aleatorios. Se revocan privilegios PUBLIC de bases de trabajo, esquema y tablas globales. No hay contraseñas en migraciones ni fallback a credenciales de migración en el cliente normal. Los scripts administrativos apuntan al PostgreSQL local en loopback. RDS requerirá aprovisionar roles mediante su administrador y URLs/TLS propias, sin superusuario para operación ordinaria.

## RLS y contexto

23 tablas empresariales tienen ENABLE y FORCE ROW LEVEL SECURITY, con política tenant_isolation para USING y WITH CHECK. `organizations` compara id; las demás organization_id con `public.current_organization_id()`. La función lee app.organization_id: ausente/vacío devuelve NULL y no concede filas; un UUID inválido produce error.

`withOrganization` valida UUID, abre una transacción interactiva y fija `set_config('app.organization_id', id, true)`. El trabajo usa el cliente transaccional recibido. Commit/rollback eliminan el contexto; se probó reutilización de una misma conexión tras éxito y excepción.

**No es autenticación.** A4 validará sesión, usuario activo y membresía vigente antes de invocarlo. No aceptar organización arbitraria del navegador. RLS no resuelve SQL injection ni autoriza roles funcionales: quien tenga la credencial de aplicación y SQL arbitrario puede fijar otro contexto. Backend, consultas parametrizadas, permisos y RLS se complementan; no hay middleware empresarial ni sesiones funcionales en A3.

Las FK compuestas incorporan organization_id e impiden relaciones cruzadas incluso con SQL administrativo. Las de solicitud/versión añaden project_id. Triggers verifican workflow/repositorio/commit/ref y permisos workflow/ambiente del mismo proyecto. No hay funciones SECURITY DEFINER.

La migración incremental `202611290004_project_integrity` verifica en INSERT y UPDATE de incidents que, cuando pipeline_execution_id no sea NULL, su solicitud corresponda a la misma organización y project_id. Sin ejecución, se conservan los incidentes manuales. La solicitud de una ejecución y el proyecto de la solicitud ya son inmutables por las migraciones 2/3: una modificación posterior de esos padres no puede invalidar la comprobación.

El mismo incremento hace inmutable github_repositories.project_id desde la creación, incluso sin versiones o permisos, y admite volver a asignar el mismo valor. Las FK previas ya impedían mover repositorios con versiones, pero no los que solo tenían workflows/permisos. No se comprueban hijos antes de permitir el traslado: esa consulta podría competir con la inserción concurrente de permisos. La prohibición incondicional del traslado elimina esa carrera y conserva permisos activos, deshabilitados e historial; nombre y otros metadatos siguen siendo editables. A3 no define una operación de traslado de repositorios. No se reasignan ni eliminan recursos para aplicar esta protección.

## Tablas globales y entradas externas

- `plans`: catálogo global, solo SELECT para la aplicación.
- `users` y `sessions`: sin lectura ni DML normal en A3; su acceso controlado de autenticación se diseñará en A4.
- `_prisma_migrations`: tabla técnica sin acceso normal.
- `github_webhook_deliveries`: organización NULL solo sin instalación/repositorio asignados. Ninguna empresa puede leer esas filas mediante RLS; una prueba confirma primero la fila y verifica invisibilidad para ambas empresas. La futura recepción/clasificación necesitará un proceso confiable con privilegios específicos, firma verificada y asociación comprobada. No existe receptor ni bypass genérico en A3.

## Integridad y evidencia

Identidad/organización inmutables, FK RESTRICT sin cascadas, únicos por ámbito, email normalizado, contadores no negativos, periodos mensuales y riesgo 0–100. Aprobaciones históricas inmutables y sin autoaprobación. Solicitudes enviadas congelan recursos, commit/ref, folio y snapshot; versiones usadas congelan identidad Git.

Intentos conservan número, solicitud, iniciador y claves; un run asignado no se reemplaza. Resultados terminales no se reescriben: un reintento crea otra fila. Índice parcial impide dos intentos activos, incluyendo UNKNOWN. DELETE revocado en ejecuciones, cambios de suscripción, evaluaciones y Outbox; cambios/evaluaciones son inmutables. Outbox permite actualizar publicación, no evidencia original.

Las transiciones completas del dominio, cuotas concurrentes, roles APPROVER/OPERATOR, último ADMIN, riesgo exclusivo Enterprise y aprobación final automática corresponden a fases posteriores. JSONB exige objetos, no valida toda semántica; SHA verifica formato, no existencia GitHub. No se afirman esos controles como implementados.

## Secretos y seed

Solo ejemplos destinados a Git. .env y variantes, llaves, .local, respaldos y cliente generado están ignorados. Las 12 cuentas usan dominios .example y Argon2id con salt distinto, memoria 19456 KiB, dos pasadas, paralelismo uno. Contraseña desde SEED_DEMO_PASSWORD; no se imprime ni versiona y no se sustituyen hashes existentes. Sin tokens originales de sesión ni credenciales GitHub sembradas.

El administrador del clúster puede cambiar esquema/políticas y leer datos; estas medidas aíslan la operación ordinaria. No se afirma seguridad de producción ni se configura AWS. Referencia: [PostgreSQL Row Security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).
