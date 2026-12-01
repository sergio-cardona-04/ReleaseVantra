# Registro de cambios

## Sin publicar

- Fase A7 local en `feat/008-fase-a7`: GitHub App RS256, OAuth user-to-server con estado de un uso/PKCE y autoridad personal/organizacional, tokens temporales de lectura en memoria, repositorios con cuotas y sincronización, workflows/YAML y permisos por ambiente, verificación exacta SHA/ref con evidencia y Outbox PENDING transaccional. Octava migración incremental y protección de identidades, contratos shared, pruebas aisladas y CI Node 24/26 ampliado. Activación externa y smoke real pendientes; sin dispatch, webhooks, workers o cambios visuales A2. Guías e informe en `docs/fase_a7/`.

- Corrección A6: rechazar políticas de cero aprobaciones con riesgo obligatorio al crear, editar el estado combinado, activar y utilizar configuraciones históricas. Se conserva cero sin riesgo, se permite desactivar/reparar explícitamente y se agregan 38 regresiones PostgreSQL; sin cambios SQL ni datos de desarrollo. El informe distingue la rama A6 ya publicada de esta corrección local y del CI remoto pendiente.

- Fase A6 en `feat/007-fase-a6`: políticas vigentes únicas por ambiente, envío idempotente con folios por empresa y snapshots inmutables, decisiones APPROVER sin autoaprobación, cancelación autorizada y transiciones terminales con Outbox PENDING atómico. Séptima migración incremental, restricciones SQL, contratos compartidos, pruebas HTTP/PostgreSQL concurrentes y CI Node 24/26 preparado. Sin cambios visuales A2, GitHub real, dispatch, workers ni datos ficticios en desarrollo. Documentación en docs/fase_a6.

- Fase A5 en `feat/006-fase-a5`: 33 rutas REST empresariales para miembros, suscripciones simuladas, cuotas, proyectos/ambientes, versiones e incidentes; autorización transaccional con sesión/RBAC/RLS, último ADMIN, bloqueo común por organización, reservas internas idempotentes y Outbox atómico. Sexta migración incremental sin modificar las cinco anteriores, tipos compartidos, suite HTTP/PostgreSQL aislada, CI Node 24/26 ampliado y documentación en docs/fase_a5. Dashboard A2 y datos de desarrollo conservados; sin funcionalidades A6 ni integraciones externas.

- Fase A4 en `feat/005-fase-a4`: registro transaccional de usuario/organización/ADMIN/suscripción, sesiones opacas con cookies y CSRF, login/logout, organizaciones autorizadas y RBAC por membresía. Broker SQL de identidad de mínimo privilegio mediante quinta migración incremental, invitaciones de un uso con plazas concurrentes, integración mínima de acceso/cuenta conservando mocks, controles HTTP, suites aisladas y documentación en docs/fase_a4. Recuperación y verificación por correo declaradas no disponibles; sin módulos A5 ni servicios externos.

- Auditoría A3: migración incremental `202611290004_project_integrity` valida proyecto de incidentes/ejecuciones en INSERT y UPDATE y hace inmutable la asociación repositorio–proyecto. Conserva metadatos editables e historial, añade casos válidos/inválidos y mantiene intactas las migraciones anteriores.

- Fase A3 en `feat/004-fase-a3`: PostgreSQL 17.12 en proyecto Compose `releasevantra`, Prisma 7.10.1, 26 tablas/65 FK, cuatro migraciones, restricciones históricas y multiempresa, FORCE RLS en 23 tablas y cuentas SQL separadas. Seed idempotente con tres planes, dos organizaciones, 12 usuarios/membresías, cuatro proyectos y diez ambientes/políticas. Pruebas PostgreSQL en bases temporales, diseño DynamoDB validado sin AWS, guías A3, respaldo/restauración y CI ampliado; sin conexión de mocks, autenticación ni cambios visuales.
- Entradas A2 ligeramente más tardías y perceptibles en todas las secciones, conservando título antes de componentes, reversibilidad y movimiento reducido.
- Recarga A2: eliminar las anclas previas de la landing antes de inicializar el router, para que la primera carga y la recarga empiecen en el banner incluso con `#features` guardado. Se conservan parámetros, historial y enlaces internos del menú.
- Tercera corrección A2: inicio estable sin restauración tardía de scroll, marca animada sin sustitución de canvas ni cambio de tamaño, banner compacto situado más abajo, carrusel automático con pausa accesible, línea del tiempo ligada 1:1 al scroll con recorrido corto y aparición/desaparición progresiva de todos los bloques.
- Ajuste A2 en `fix/003-arreglos-landing`: navbar pública transparente; hover con escala leve, subrayado desde el centro y brillo tenue; menú móvil oscuro rediseñado con transiciones de entrada/salida e icono animado. Cierre accesible, movimiento reducido y cambio a escritorio verificados.
- Segunda corrección A2: navbar fija y negra solo con menú abierto; hero centrado y más pequeño; títulos uniformes, escenas de solicitud, proceso y seguridad ligadas al scroll reversible; carrusel manual de funciones, diagrama GitHub debajo del texto y Team destacado inicialmente con selección interactiva de planes. Retirados los adornos y controles solicitados; introducción del hero finita y alternativa estática para movimiento reducido o poca altura.
- Fase A2: identidad oscura, tokens semánticos y tipografías Geist locales.
- Landing con GradientASCII, TechText y TextType adaptados de las fuentes suministradas, introducción finita y alternativas accesibles.
- Rutas públicas, registro conceptual, invitaciones y formularios sin persistencia ni autenticación.
- Layout empresarial y módulos navegables con mocks tipados de Astera Digital y FaroWare Systems.
- Selectores de organización, cinco roles y tres planes; estados de GitHub, ejecuciones y riesgo Enterprise ilustrativos.
- Componentes compartidos con base shadcn/ui, Radix y Lucide; navegación móvil y diálogos accesibles.
- Cobertura E2E de A2 y conservación de pruebas de salud A1 en configuración.
- Documentación A2, evidencias visuales y avisos de terceros; sin cambios de backend ni infraestructura.

- Documentación específica de A1 organizada en `docs/fase_a1/`, con referencias actualizadas.
- Convención permanente de carpetas por fase; documentos generales directamente en `docs/`.

## 0.1.0 — 2026-11-24

- Base A1 con npm workspaces, React/Vite/Tailwind y Express/TypeScript.
- Contrato compartido de salud, configuración validada, errores JSON y cierre ordenado.
- Pantalla introductoria con conexión real a la API y recuperación de errores.
- Herramientas de formato, lint, tipos, pruebas HTTP/E2E y compilación.
- Workflow CI sin despliegues ni secretos.
- Documentación de arquitectura, convenciones, referencias, alcance e informe A1.
- Script local de notificación Windows, solicitado por el usuario.
