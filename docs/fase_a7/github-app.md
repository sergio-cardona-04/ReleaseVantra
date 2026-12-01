# A7 — Registro, autorización y operación de GitHub App

La implementación utiliza GitHub App y autorización user-to-server para vincular; GitHub OAuth no reemplaza el login A4. La activación real requiere una App e instalación legítimas. Esta entrega no crea ni configura recursos remotos automáticamente.

## Registro manual

1. En GitHub, abre Settings → Developer settings → GitHub Apps → New GitHub App, en la cuenta propietaria elegida. Usa un nombre como **ReleaseVantra Dev** si está disponible; anota el slug real.
2. Configura la Homepage URL de tu entorno. En User authorization callback URL usa exactamente `http://127.0.0.1:5173/api/github/connect/callback` para desarrollo con el proxy Vite, o la URL HTTPS pública equivalente. La sesión ReleaseVantra debe estar en ese mismo origen. Si usas otros puertos, modifica la URL y el proxy conjuntamente.
3. No actives Device Flow. El flujo usa OAuth authorization code con PKCE S256 y estado propio. No necesitas Setup URL; no configures una redirección de instalación como prueba de autoridad. Desactiva **Active** en Webhook; no existe receptor A8.
4. En Repository permissions configura **Metadata: Read-only**, **Contents: Read-only**, **Actions: Read-only**. No solicites Secrets, Administration, Contents write o Workflows write.
5. Para conectar cuentas de organización GitHub, configura además **Organization permissions → Members: Read-only**. Se usa exclusivamente para consultar la membresía del usuario autenticado y demostrar `state=active`, `role=admin`, IDs de usuario/organización coincidentes. Sin esa evidencia, la conexión de organizaciones se rechaza. Una App de uso exclusivo personal no necesita Members. No se usa ese permiso para ampliar los tokens de repositorio.
6. Elige instalación solo en la cuenta propia o en cuentas autorizadas para el propósito del entorno. Genera una clave privada y un Client Secret desde la página de la App. Guarda el PEM fuera del checkout y protege sus permisos de archivo. Anota App ID y Client ID; son identificadores distintos.
7. Instala la App en la cuenta/repositorios autorizados desde **Install App**, preferentemente seleccionando solo el repositorio de prueba propio. Obtén el installation ID real desde la administración GitHub de esa instalación. Introducirlo en ReleaseVantra solo selecciona el objetivo; no demuestra autoridad.
8. Suministra la configuración solo al backend, reinícialo, inicia sesión A4, activa tu organización y sigue el flujo HTTP de [API](api.md). La vinculación exige el propietario personal exacto o un propietario de organización confirmado; un colaborador que solo lee repositorios no basta.

## Configuración exclusiva del backend

Usa `apps/api/.env` ignorado por Git o el entorno del proceso. El `.env` raíz se reserva a persistencia y la API no importa de él variables GitHub. No uses `VITE_*`, URLs con credenciales, claves en React ni valores secretos en comandos o capturas.

| Variable                      | Uso                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `GITHUB_APP_ID`               | App ID decimal                                                                     |
| `GITHUB_APP_CLIENT_ID`        | Client ID para OAuth e issuer JWT                                                  |
| `GITHUB_APP_CLIENT_SECRET`    | Intercambio OAuth y derivación de clave PKCE                                       |
| `GITHUB_APP_SLUG`             | Slug real para enlace manual de instalación                                        |
| `GITHUB_APP_CALLBACK_URL`     | Callback exacto `/api/github/connect/callback`, HTTPS salvo loopback de desarrollo |
| `GITHUB_APP_PRIVATE_KEY`      | PEM en secreto de entorno; admite saltos reales o `\n`                             |
| `GITHUB_APP_PRIVATE_KEY_PATH` | Alternativa: ruta privada fuera del repositorio; se resuelve realpath              |
| `GITHUB_API_BASE_URL`         | Solo `https://api.github.com`, valor predeterminado                                |

Elegir exactamente una fuente de clave. No se admite RSA menor de 2048 bits ni otro tipo de clave. Configuración ausente/incorrecta produce 503 `GITHUB_NOT_CONFIGURED` al intentar usar GitHub; no impide salud ni el arranque sin integración. `.gitignore` ya protege `.env*`, PEM, key, p12/pfx y credenciales locales. La versión REST centralizada es `2026-03-10`.

## Autoridad y estado OAuth

`POST /api/github/connect/start` requiere ADMIN, sesión, organización, Origin y CSRF. Genera estado y verificador de 32 bytes aleatorios; devuelve URL OAuth y enlace de instalación. El intento queda vinculado a token de sesión, usuario, membresía, tenant, propósito CONNECT y diez minutos. PKCE usa S256. El callback consume atómicamente el estado antes de la red, compara todas las vinculaciones y rechaza expirados/repetidos; un fallo requiere iniciar otro intento.

El servidor intercambia código/verificador, consulta `/user`, `/user/installations` y la instalación mediante JWT de nuestra App. Verifica App ID, account ID/tipo, permisos y ausencia de suspensión. Para usuario personal exige ID del propietario; para organización, membresía activa ADMIN verificada. El callback revalida ADMIN/sesión/tenant y vencimiento después de la red. La unicidad global SQL rechaza claims entre empresas incluso concurrentes. No se transfieren instalaciones mediante PATCH y no se conservan tokens OAuth.

Una respuesta correcta contiene solo metadata de instalación, nunca credenciales. La conexión funcional por HTTP termina en JSON; no hay pantalla empresarial GitHub A7. Una sesión cambiada o cambio de organización activa invalida el intento.

## Rotación y revocación

Para rotar RSA: genera una segunda clave en la misma App, cambia el secreto/ruta del backend, reinícialo para vaciar caché y comprueba acceso autorizado; revoca después la clave anterior. No guardes PEM en GitHub Actions o artefactos. Para rotar Client Secret: genera/reemplaza el secreto, actualiza el backend y reinicia; los intentos OAuth abiertos cifrados con el anterior ya no podrán completarse y deben reiniciarse. Evita registrar excepciones de configuración o cuerpos OAuth. El código devuelve errores sanitizados.

Desvincular en ReleaseVantra marca REMOVED o UNLINKED localmente; no desinstala la App en GitHub ni borra historia. Para retirar permisos externos utiliza GitHub manualmente y sincroniza. REMOVED exige nueva prueba OAuth; SUSPENDED puede recuperarse mediante sincronización con evidencia actual. A7 no detecta cambios automáticamente mediante webhooks.

## Smoke externo opcional

Esta prueba separada valida App JWT, token temporal, instalación, lista autorizada, repositorio, workflows y commit/ref. No verifica por sí sola la autoridad OAuth sobre una organización ReleaseVantra: completa también el flujo HTTP anterior.

Después de registrar/instalar legítimamente, configura en el entorno privado del backend:

```env
GITHUB_ALLOW_REAL_SMOKE=1
GITHUB_SMOKE_INSTALLATION_ID=
GITHUB_SMOKE_REPOSITORY_ID=
GITHUB_SMOKE_COMMIT_SHA=
GITHUB_SMOKE_REF=
```

Completa IDs reales y SHA/ref conocidos del repositorio autorizado, y ejecuta desde la raíz:

```bash
npm run test:github:real
```

La prueba no toca PostgreSQL, no modifica el repositorio y no ejecuta Actions. Solo solicita credenciales efímeras y lecturas. No pertenece a `npm test`, `test:github` ni CI. Un error no imprime el objeto de excepción. Retira el flag después de ejecutarla y conserva únicamente el resumen no sensible del resultado. **En esta entrega no se ejecutó: no existe configuración de App real. Validación externa pendiente.**

## Fuentes oficiales consultadas

- [JWT de GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app).
- [User access tokens, authorization code y PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).
- [Installation access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).
- [REST Apps](https://docs.github.com/en/rest/apps/apps), [installations](https://docs.github.com/en/rest/apps/installations).
- [Membresía de organización del usuario autenticado](https://docs.github.com/en/rest/orgs/members#get-an-organization-membership-for-the-authenticated-user).
- [Versiones REST](https://docs.github.com/en/rest/about-the-rest-api/api-versions).
