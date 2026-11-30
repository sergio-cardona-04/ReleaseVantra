# Contratos HTTP de identidad — A4

Base `/api`, JSON UTF-8. Contratos públicos en packages/shared/src/index.ts; validadores estrictos en modules/identity/validation.ts. No se devuelven modelos Prisma completos, hashes, contraseñas ni tokens de sesión en JSON. El enlace de invitación es la excepción explícita de una respuesta de emisión al ADMIN.

## Rutas

| Método/ruta                         | Acceso                                         | Resultado                                                                 |
| ----------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------- |
| GET /health                         | Público, sin PostgreSQL                        | 200 `{status:"ok"}` sin cambios                                           |
| GET /plans                          | Público                                        | 200 `{plans:[{code,name,priceUsdCents,maxUsers}]}` desde SQL              |
| GET /auth/csrf                      | Público                                        | 200 `{csrfToken}` y cookie anónima si hace falta                          |
| POST /auth/register                 | Anónimo, CSRF                                  | 201 perfil; cookie de sesión nueva; alta completa atómica                 |
| POST /auth/login                    | Público, CSRF                                  | 200 perfil, cookie nueva, organización inicial sin seleccionar            |
| POST /auth/logout                   | Sesión, CSRF                                   | 204; revocación SQL y eliminación de cookies                              |
| GET /auth/me                        | Sesión                                         | 200 perfil/contexto vigente                                               |
| GET /organizations                  | Sesión                                         | 200 `{organizations:[...]}` propias/activas                               |
| POST /organizations                 | Sesión, CSRF                                   | 201 perfil con nueva organización ADMIN seleccionada                      |
| POST /organizations/:id/activate    | Sesión, CSRF                                   | 200 perfil; solo membresía/organización activas propias                   |
| GET /organizations/:id              | Sesión, organización activa, organization.read | 200 `{organization}` consultada con RLS                                   |
| POST /organizations/:id/invitations | Sesión, ADMIN, CSRF                            | 201 `{invitation:{id,email,role,expiresAt},invitationUrl}` de un solo uso |
| POST /invitations/preview           | Token de invitación, CSRF                      | 200 `{organizationName,email,role,expiresAt}`, sin consumir               |
| POST /invitations/accept            | Token, CSRF; sesión si la cuenta existe        | 201 perfil y nueva cookie; consumo transaccional                          |

No existe endpoint de recuperación de contraseña, CRUD de miembros/proyectos ni módulos A5–A9. `/forgot-password` es una pantalla que declara la indisponibilidad del transporte de recuperación. Rutas no implementadas responden 404.

## Entradas

PersonRegistration:

```text
{firstName, lastName, email, password, confirmation}
```

Nombre 1–100, apellidos 1–150, email válido hasta 255, contraseña/confirmación coincidentes de 12–128 caracteres. Login recibe solo email/password, con password de 1–128 para credenciales existentes. Email se normaliza; contraseña no se recorta.

OrganizationRegistration:

```text
{name, slug, industry, description?, timezone, plan}
```

Nombre 1–150, slug 1–80 con minúsculas/números/guiones, sector 1–100, descripción hasta 2000, zona IANA válida hasta 80 y plan TEAM/BUSINESS/ENTERPRISE disponible en SQL. Precios/cuotas se consultan de plans.

Register recibe `{person:PersonRegistration,organization:OrganizationRegistration}`. Create organization recibe OrganizationRegistration. Activate recibe `{}` con UUID de ruta; no acepta un rol. Invitation recibe `{email,role}` donde role es uno de los cinco roles y la organización se determina por contexto autorizado. Preview recibe `{token}`; Accept recibe `{token,person?}`. Tokens opacos de 43 caracteres base64url. En cuenta existente se autentica mediante login y se acepta sin intentar reemplazar contraseña. Campos desconocidos se rechazan con 422.

## Perfil de sesión

```text
{
  user: {id, firstName, lastName, email, emailVerified},
  organizations: [{id, name, slug, role, membershipId}],
  activeOrganization: {id, name, slug, role, membershipId} | null,
  session: {expiresAt}
}
```

No incluye id/token/hash de sesión. Cada rol pertenece a una organización. Una identidad válida puede no tener organización activa y aun así gestionar su sesión, elegir otra autorizada o crear su propia organización. No puede leer recursos empresariales sin seleccionar contexto.

## Solicitudes y errores

El cliente usa credentials:same-origin y solicita CSRF antes de cada POST. Enviar Origin exacto configurado, Content-Type:application/json y X-CSRF-Token. No enviar el token de sesión como JSON o header alternativo: solo cookie HttpOnly. Sin CORS abierto. Límite de cuerpo 16 KiB, Cache-Control:no-store, Referrer-Policy:no-referrer.

Errores conservan `{error:{code,message,fields?}}`. fields contiene nombres de campos, no valores. 400 JSON inválido/HTTPS requerido; 401 sesión o credenciales inválidas; 403 origen/CSRF/capacidad/contexto; 404 recurso inaccesible o invitación no disponible; 409 unicidad/estado/plazas; 413 tamaño; 415 tipo; 422 validación; 429 límite; 503 dependencia/configuración no disponible. Credenciales incorrectas y usuario inexistente comparten mensaje/código. Estados de invitación no disponibles no revelan si venció, fue usada o revocada.

No se utiliza un error SQL original como mensaje HTTP. Autenticación y autorización se aplican antes de operaciones protegidas. Origin/CSRF también se exigen en operaciones anónimas, por lo que una mutación sin cookie CSRF puede recibir 403 antes de comprobar una sesión.
