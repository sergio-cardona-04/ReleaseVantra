# Diseño DynamoDB — A3

Tabla futura `ReleaseVantraAuditEvents`, según páginas 32–34 del plan. Sin tabla real, contenedor, SDK, worker ni recurso facturable. Publicación A9 e infraestructura B4. El [ejemplo JSON](audit-event.example.json) se valida con Zod en `apps/api/tests/audit-design.test.ts`: es diseño, no un evento publicado ni un validador empresarial operativo.

## Atributos

| Atributo                                  | Tipo/convención                                                  |
| ----------------------------------------- | ---------------------------------------------------------------- |
| PK                                        | String `ORG#<organization_uuid>`                                 |
| SK                                        | String `EVENT#<timestamp_utc>#<event_uuid>`                      |
| GSI1PK                                    | String `ORG#<organization_uuid>#RESOURCE#<type>#<resource_uuid>` |
| GSI1SK                                    | Igual a SK                                                       |
| eventId                                   | UUID estable de outbox_events.id                                 |
| organizationId                            | UUID autorizado, coincide en ambas particiones                   |
| eventType                                 | String de evento                                                 |
| resourceType, resourceId                  | Tipo y UUID; sin FK física DynamoDB                              |
| actorUserId, actorMembershipId, actorRole | Opcionales; identidad y rol al momento de la acción              |
| action, result                            | Acción y SUCCESS/DENIED/ERROR                                    |
| requestId, executionId                    | UUID opcionales de correlación HTTP/ejecución                    |
| timestamp                                 | UTC ISO 8601 con milisegundos                                    |
| metadata                                  | Map mínimo; ejemplo v1 con valores escalares públicos            |
| schemaVersion                             | Number, inicialmente 1                                           |

GSI1 usa GSI1PK como hash y GSI1SK como rango, proyección propuesta ALL sujeta a costes B4. Timestamp fijo desde Outbox, no recalculado en reintentos. Formato fijo conserva orden lexicográfico; UUID desempata. El ejemplo usa UUID válidos en lugar de los identificadores abreviados ilustrativos del PDF.

## Consultas

Últimos eventos: Query con `PK = :organization`, `ScanIndexForward=false`, `Limit=50`; continuar con ExclusiveStartKey desde LastEvaluatedKey. Para fechas, añadir `SK BETWEEN :start AND :end`, con prefijos EVENT# y UTC fijo. Backend construye claves desde organización autenticada, sin aceptar PK arbitrarias del navegador.

Historial de solicitud: Query en `IndexName=GSI1`, `GSI1PK = :resource`, donde resource es `ORG#<org>#RESOURCE#DEPLOYMENT_REQUEST#<uuid>`. Mismo orden/paginación. Sin Scan ni filtrado global para separar empresas. El GSI es eventualmente consistente. Cursores ligados a organización/consulta y validados por backend futuro.

## Publicación futura y seguridad

Operación y evento Outbox se confirman en una transacción SQL. Worker posterior hará PutItem con `attribute_not_exists(PK) AND attribute_not_exists(SK)`. Reintentos conservan eventId/claves; una colisión solo contará como publicación previa al comprobar identidad/contenido. No regenerar IDs para esconderla. Intentos, next_retry_at y conciliación resolverán fallos entre sistemas. A3 deja tablas/índices y prueba rollback conjunto; no hace llamadas externas dentro de transacciones.

Rol futuro con PutItem y Query sobre tabla/GSI, sin UpdateItem/DeleteItem normales. Una EC2 con IAM compartido no distingue automáticamente empresas: LeadingKeys solo añade separación con identidades/contextos IAM diferenciados. Backend debe autorizar y construir claves.

Metadatos permitidos por tipo, nunca contraseñas, cookies, tokens, llaves, URLs con credenciales ni payloads completos GitHub. Map válido no acredita ausencia de secretos: listas permitidas y límites en A9. HTTPS/cifrado en reposo en B4. Propuesta on-demand sujeta a presupuesto; sin TTL automático inicial para conservar evidencia incluso al archivar recursos. Revisar volumen, particiones y retención con cargas reales.
