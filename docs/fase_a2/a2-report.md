# Informe de implementación y validación — A2

Entrega inicial: 24 de noviembre de 2026, `feat/002-fase-a2`. Última corrección: 29 de noviembre de 2026, `fix/003-arreglos-landing`.

Control visual adicional de la entrega inicial: **`GATE: OPEN 35 (rounds used up)`**, sin excepciones ni hallazgos ocultados. Las verificaciones iniciales del proyecto y las 17 pruebas E2E aprobaron. El control de plantilla no quedó en PASS. Este resultado y las capturas de `evidence/` son históricos; las correcciones posteriores se detallan a continuación.

## Primera corrección de navbar — registro histórico

Alcance de la primera revisión: exclusivamente la navegación pública, sus estados de interacción y el menú hamburguesa, dentro de A2. La navbar se volvió transparente para mostrar el fondo. Los enlaces tienen hover y foco con escala leve, subrayado desde el centro y brillo discreto. El menú móvil conserva el tema oscuro y separa enlaces de producto y cuenta mediante jerarquía, filas y descripciones breves.

Se añadieron transiciones de apertura y cierre sin desmontar el panel, además del cambio animado hamburguesa/cruz. El menú cerrado permanece inaccesible mediante `inert` y `aria-hidden`. Escape, clic en enlace y retorno del foco siguen funcionando. Cambiar a escritorio cierra el menú y libera el bloqueo del scroll. Las preferencias de movimiento reducido eliminan las transiciones y transformaciones de texto/panel.

Los cambios de código se limitan a `public-layout.tsx` y las reglas de navegación de `styles.css`. Las pruebas adicionales se incorporaron al archivo existente `tests/e2e/a2-states.spec.ts`: transparencia, escala/subrayado, apertura/salida, alternancia rápida, cambio de viewport, navegación por anclas, tamaños pequeños y movimiento reducido. Las capturas de comprobación se guardan en `.local/navbar-hover.png` y `.local/navbar-mobile-open.png`, ignoradas por Git. No se reemplazan las evidencias históricas ni se vuelve a certificar con el chequeo global de plantilla una corrección limitada a la navbar.

Para esta comprobación se reutilizan los servidores locales que el usuario ya tenía activos mediante una configuración temporal en `.local/navbar-playwright.config.ts`, sin cambiar `playwright.config.ts` ni detener los procesos ajenos. No se realizan commits ni pushes y no se crean carpetas de documentación.

Validación de esta corrección: `npm run check` aprobado (formato, lint, tipos, 10 pruebas de API y compilación); `npx playwright test --config .local/navbar-playwright.config.ts` aprobado con **20 pruebas E2E**. Las capturas de hover de escritorio y menú abierto de 390 × 844 px se inspeccionaron visualmente. Las pruebas adicionales verifican también anchos de 320 y 820 px con viewport de poca altura, movimiento reducido, cierre con Escape y navegación a las anclas existentes. `git diff --check` no detectó errores de whitespace.

## Segunda corrección de landing — registro histórico del 29 de noviembre de 2026

Se continúa en A2, en `fix/003-arreglos-landing`. La navbar queda fija: salida y regreso breve al comenzar a bajar, visible al subir, transparente con menú cerrado y negra con menú abierto. Se conservan las transiciones, el foco y los estados accesibles de la primera corrección.

Se aplicó una jerarquía más contenida tomando como referencia [GitHub Actions](https://github.com/features/actions?locale=es-419). El hero está centrado y tiene un único CTA; se retiraron la línea azul, «Explorar funciones», el aviso de prototipo del hero, el control de pausa y su banda inferior. La introducción de los efectos termina a los 4,6 segundos y el fondo queda quieto. Se eliminó la marca gigante de cierre. Los títulos de las secciones y los nombres de planes conservan un color uniforme.

Solicitud y seguridad tienen escenas fijas de tres pasos, con puntos iniciales, revelación de texto/icono y brillo del paso activo. El proceso usa una línea del tiempo vertical con cinco hitos y una referencia de commit compacta. El carrusel de funciones es manual, con controles y hover. El diagrama GitHub aparece debajo del texto. Team comienza seleccionado y el destacado cambia con hover, clic, foco o rueda dentro de otra tarjeta.

Los títulos entran antes que sus componentes. Las secuencias dependen del scroll nativo y se revierten al subir; no se intercepta la rueda ni se cambia el desplazamiento de la página. En movimiento reducido, poca altura o cuando una composición no cabe, se presenta completa en flujo normal. Al ampliar el viewport recupera su animación si dispone de espacio.

Los detalles técnicos están en [implementación](implementation.md#composición-y-movimiento-de-la-landing--29-de-noviembre-de-2026). La cobertura se amplió en `tests/e2e/landing-motion.spec.ts`, conservando los flujos A2 y la salud A1. Se revisan escenas hacia delante y atrás a 1440 × 900 y 390 × 844 px, cinco hitos, navbar fija, carrusel, planes, entrada escalonada, diagrama debajo del texto, movimiento reducido y recuperación después de redimensionar desde 320 px.

Las capturas actuales se guardan en `.local/landing-*.png`, ignoradas por Git. Las evidencias y mediciones iniciales siguientes siguen siendo históricas; no se sustituyen ni se presentan como una recertificación del checker de plantilla. No hay nuevas dependencias, cambios de backend o CI, commits, pushes, despliegues ni carpetas de documentación nuevas.

Validación de esta iteración: **28 pruebas Chromium aprobadas**, ejecutadas con `npx playwright test --config .local/navbar-playwright.config.ts --workers 3`, reutilizando los servidores del usuario. `npm run check` verifica formato, lint, tipos, las 10 pruebas de API y compilación. Se inspeccionaron capturas actuales del hero en escritorio/móvil, solicitud, seguridad, línea del tiempo, GitHub, carrusel y planes. Se comprobó además el espacio disponible a 320, 768, 820, 1024 y 1440 px; las escenas que no caben usan la alternativa completa. `git diff --check` no informa errores de whitespace.

## Tercera corrección de landing — inicio, hero y fluidez

Se mantiene `fix/003-arreglos-landing`, dentro de A2. La navegación controla ahora la posición inicial antes de pintar y desactiva la restauración automática del navegador. Se cancelan frames de anclas pendientes al cambiar de ruta y se evita el anclaje automático de scroll por cambios de medidas de la landing. Las rutas sin ancla vuelven al inicio; los enlaces explícitos a GitHub o seguridad siguen dirigiéndose a sus secciones.

Se corrigió la sustitución de TechText por el título HTML a los 4,6 segundos, que cambiaba las medidas visibles. El canvas permanece montado, hereda el mismo tamaño responsive del h1 y termina su propia entrada sin cambiar de representación. Solo el fondo se congela a los 4,6 segundos; el subtítulo escribe una frase y oculta el cursor. El banner agrupa sus textos con márgenes menores y sitúa el bloque debajo del centro vertical, conservando el CTA dentro del primer viewport.

El carrusel avanza automáticamente a 35 px/s y repite sus tarjetas sin salto visual. Los duplicados son decorativos e inertes. Se puede pausar con el cursor, el foco o el botón dedicado; no se ejecuta fuera de pantalla, con pestaña oculta ni con movimiento reducido. Las flechas manuales se conservan y detienen el autoplay al usarlas.

La línea del tiempo reduce su tramo fijo al recorrido efectivo de la lista y la mueve a razón de un píxel por píxel de scroll, con énfasis continuo entre hitos. Un gesto fuerte cruza el tramo sin capturar ni frenar la rueda. La aparición de todas las secciones se calcula usando la posición real de sus títulos y componentes, inicializada antes de pintar; se ocultan progresivamente cuando se retrocede. No se añadieron librerías de scroll ni nuevas dependencias.

Se añadió `tests/e2e/landing-regressions.spec.ts` para entrada/recarga con fuentes tardías, conservación de anclas, canvas estable, banner dentro del viewport, autoplay y pausa, movimiento reducido y aparición/desaparición de las siete secciones. Se amplió la comprobación de la línea del tiempo para verificar desplazamiento 1:1 y salida con un gesto fuerte. Las capturas auxiliares siguen en `.local/`, sin crear carpetas de documentación ni reemplazar las evidencias históricas. No se hacen commits ni pushes.

Validación final de esta corrección: **33 pruebas Chromium aprobadas**, reutilizando los servidores locales con `npx playwright test --config .local/navbar-playwright.config.ts --workers 3`. `npm run check` aprobado: formato, lint, tipos, 10 pruebas de API y build. El banner se comprobó a 320 × 568, 390 × 844, 768 × 1024, 1024 × 768 y 1440 × 900 px. Las capturas de hero, carrusel y línea del tiempo se inspeccionaron en navegador; `git diff --check` no informa errores de whitespace. Las mediciones de rendimiento iniciales no se presentan como mediciones nuevas de esta corrección.

## Corrección de recarga — fragmentos conservados en la dirección

La corrección anterior cubría cargas sin fragmento, pero dejaba activas las anclas iniciales. Se reprodujo la entrada a `/#features`, que dirige al apartado «Tu próxima versión»; recargar una dirección con ese fragmento permite volver al mismo apartado aunque el usuario haya desplazado la página a otro lugar.

`main.tsx` elimina el fragmento inicial de `/` antes de crear `BrowserRouter`. La dirección conserva sus parámetros y el estado de historial; no se añade una entrada ni se ejecutan temporizadores para forzar continuamente el scroll. Una carga completa, incluida la de un marcador con ancla, empieza en el banner. Pulsar GitHub o Seguridad dentro de la página sigue llevando a su sección; recargar después vuelve al inicio.

Se añadió `landing-reload.spec.ts`: dos tamaños (1440 × 900 y 390 × 844), cuatro direcciones iniciales (sin fragmento, `#features`, `#github`, `#security`), y recargas desde versiones, proceso y planes. La prueba espera la inicialización de la landing, las fuentes y dos frames antes de comprobar el scroll, evitando aprobar antes de un salto tardío. También se comprueba el clic real en las anclas con movimiento normal y la posición después de terminar la introducción. Las pruebas de primera carga salen a `about:blank` para distinguir una navegación de documento completo de un cambio de fragmento dentro del mismo documento.

La regresión nueva falló antes del arreglo al conservar `#features` en la dirección. Se mantiene la rama `fix/003-arreglos-landing`, sin commits, pushes, dependencias ni carpetas de documentación nuevas.

Validación: **36 pruebas Chromium aprobadas** con `npx playwright test --config .local/navbar-playwright.config.ts --workers 3`; `npm run check` aprobado (formato, lint, tipos, 10 pruebas de API y compilación). Se reutilizaron los servidores locales del usuario. `git diff --check` no detectó errores de whitespace.

## Preparación de la integración en main

El usuario autorizó el commit y push de `fix/003-arreglos-landing` y su integración en `main`, tanto en GitHub como localmente. Las menciones anteriores a «sin commit ni push» describen las etapas de revisión antes de esa autorización. `main` todavía estaba en la base A1, por lo que la integración incluye el prototipo A2 y las correcciones de landing de esta rama.

El último ajuste retrasa ligeramente la aparición de títulos y componentes, mantiene la inversión al subir y asegura la aparición completa del cierre al terminar el documento. Los valores actuales se describen en [implementación](implementation.md#composición-y-movimiento-de-la-landing--29-de-noviembre-de-2026). Se conservan las evidencias históricas y el alcance de prototipo, sin avanzar a A3.

La rama se publicó con `dac74a8` y se abrió el [PR #1](https://github.com/sergio-cardona-04/ReleaseVantra/pull/1). La primera ejecución de GitHub Actions aprobó `npm run check` en Node 24 y 26, pero detectó un desajuste de destino de ancla con fuentes tardías en las pruebas de navegador de Node 26; la matriz canceló Node 24. También apareció una lectura anterior al frame de actualización en la prueba de desplazamiento de la línea del tiempo.

Antes del merge se corrigió la navegación para esperar las fuentes y la estabilización del layout, conservando la cancelación al cambiar de ruta. La prueba ahora retrasa las fuentes 1200 ms. La comprobación de la línea del tiempo espera el paso activo antes de medir el movimiento de 40 px, manteniendo la precisión original. El merge queda condicionado a una nueva ejecución remota aprobada; el historial y los resultados finales quedan vinculados al PR.

La siguiente ejecución aprobó toda la matriz Node 24 y las correcciones de navegación en Node 26. Este último runner agotó los 5 segundos de espera mientras todavía escribía el último tramo del subtítulo. La aserción mantiene el texto completo exacto y permite hasta 10 segundos para terminar esa animación; no se modifican su velocidad ni los timeouts globales de la suite.

## 1. Resultado

La base A1 se convirtió en un prototipo de ReleaseVantra con landing pública, identidad oscura, registro e invitaciones conceptuales y navegación empresarial. Los módulos representativos tienen estados y acciones explorables, sin crear cuentas, membresías, aprobaciones ni ejecuciones reales.

La landing incluye características, proceso Conectar → Solicitar → Aprobar → Ejecutar → Auditar, GitHub, seguridad prevista, los tres planes y CTA. Se mantuvieron la API, el contrato de salud y las pruebas de A1.

## 2. Estructura final

La [documentación de implementación](implementation.md#estructura) contiene el árbol completo. Los archivos principales son:

```text
apps/web/src/
├── app.tsx
├── styles.css
├── landing.css
├── layouts/{public-layout,app-layout}.tsx
├── components/
│   ├── ui/{button,dialog,primitives,tabs}.tsx
│   ├── react-bits/                 # Componentes suministrados, TSX y CSS
│   ├── feature-carousel.tsx
│   └── workspace/                 # Encabezado y tabla de ejecuciones
├── pages/
│   ├── landing.tsx
│   ├── auth.tsx
│   ├── public-pages.tsx
│   ├── workspace.tsx
│   └── workspace/                 # Nueve módulos de presentación
├── mocks/{data,demo-context,features}.ts
└── hooks/{use-motion,use-focus-trap,use-landing-motion,use-public-header}.ts
tests/e2e/{intro,a2,a2-states,landing-motion,landing-regressions,landing-reload}.spec.ts
docs/fase_a2/{implementation,a2-report}.md
docs/third-party-notices.md
```

El acuerdo original se conserva en su ubicación; se excluyó únicamente del reformateo automático. No se modificaron los documentos de A1, `apps/api`, `packages/shared` ni el workflow CI.

## 3. Componentes

Se incorporaron Button con variantes, Input, Select, Textarea, campos con errores asociados, mostrar/ocultar contraseña, Card, DataTable, Badge, Tabs, Dialog, menú desplegable, Alert, EmptyState, Skeleton y Progress. Sidebar, topbar, marca, encabezados y controles de demostración se comparten entre módulos.

Button, `cn` y la composición accesible siguen la base shadcn/ui; Radix gestiona diálogos, tabs y menú del usuario. Lucide aporta la iconografía. `HealthStatus` reutiliza el cliente HTTP validado de A1 y conserva cancelación, error y reintento.

## 4. React Bits y compatibilidad

Las implementaciones originales suministradas se adaptaron a TypeScript estricto, conservando sus algoritmos y estilos. GradientASCII usa WebGL2 nativo; TechText, Canvas 2D; TextType, GSAP. Se añadieron tipos de props, estado, glifos, programas y uniforms, sin desactivar verificaciones.

Se mantiene `ReleaseVantra` como título HTML accesible y respaldo del canvas. El fondo tiene ASCII estático y los efectos se cargan con `React.lazy`. La pausa explícita inicial se sustituyó por una introducción finita en la segunda corrección; con movimiento reducido se usa la alternativa estática. El fondo se limita a DPR 1 y 30 fps en el hero y se congela después de la introducción. No se añadieron efectos a tablas o formularios.

| Dependencia incorporada          | Versión |
| -------------------------------- | ------- |
| react-router-dom                 | 7.18.7  |
| radix-ui                         | 1.8.1   |
| lucide-react                     | 1.79.0  |
| gsap                             | 3.15.1  |
| class-variance-authority         | 0.7.1   |
| clsx                             | 2.1.1   |
| tailwind-merge                   | 3.7.1   |
| Geist / Geist Mono de Fontsource | 5.3.0   |

Se comprobaron los requisitos de runtime y peers en npm; la instalación no presentó conflictos y el lockfile fija las versiones. Las licencias están documentadas en [avisos de terceros](../third-party-notices.md). React Bits conserva su aviso MIT + Commons Clause; shadcn/ui, MIT; las fuentes, SIL OFL. GSAP se usa conforme a su licencia estándar para aplicaciones web.

## 5. Navegación y flujos

Rutas públicas: `/`, `/features`, `/pricing`, `/login`, `/register`, `/register/organization`, `/forgot-password`, `/invite/:token` y `/docs`. Existe una vista 404.

Rutas empresariales: dashboard, proyectos y detalle, versiones, solicitudes y detalle/preparación, aprobaciones, ejecuciones, incidentes, auditoría, GitHub, miembros, suscripción, políticas, Release Intelligence y configuración bajo `/app`. El [mapa completo](implementation.md#rutas) especifica cada ruta.

El registro avanza por administrador → organización → plan → confirmación conceptual. No guarda contraseñas ni crea entidades. Las invitaciones tienen variantes cuenta existente/nueva e inválida/caducada; la ruta fija `/invite/demo` permite explorar la aceptación. FaroWare ilustra el límite de cinco miembros Team. Los selectores de organización, rol y plan se reinician al recargar.

## 6. Diseño, responsive y accesibilidad

Se aplicó la paleta acordada mediante tokens semánticos: fondo `#090909`, superficies `#171717`, blanco, texto secundario `#A3A3A3`, borde `#303030` y acento `#93C5FD`. Los colores semánticos acompañan textos e iconos. Geist y Geist Mono se sirven localmente.

El hero ocupa al menos `100svh`. Las columnas, paneles y formularios se adaptan al ancho; las tablas anchas se desplazan dentro de su propio contenedor. La sidebar pasa a un menú móvil y no recibe foco mientras está cerrada. Se añadieron foco visible, salto al contenido, labels, asociación de errores, Escape y retorno de foco en menús y diálogos.

Se verificó ausencia de desbordamiento de página a 320, 390, 768, 820 y 1440 px. Las comprobaciones automatizadas no equivalen a una certificación WCAG ni a pruebas físicas con todos los dispositivos y lectores de pantalla.

## 7. Pruebas de la entrega inicial — registro histórico

Entorno local: Windows, Node 26.10.0 y npm 11.19.1. No se ejecutó una matriz local Node 24 ni se publicó esta rama para lanzar CI remoto.

| Comando                | Resultado observado                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `npm ci`               | Instalación reproducible correcta; 407 paquetes auditados, cero vulnerabilidades informadas |
| `npm run format:check` | Correcto                                                                                    |
| `npm run lint`         | Correcto, cero advertencias permitidas                                                      |
| `npm run typecheck`    | Correcto: workspaces y herramientas/E2E                                                     |
| `npm test`             | 10 pruebas de API aprobadas, tres archivos                                                  |
| `npm run build`        | Shared, API y web compilados correctamente                                                  |
| `npm run check`        | Cadena completa aprobada, también después de `npm ci`                                       |
| `npm run test:e2e`     | 17 pruebas Chromium aprobadas                                                               |
| `git diff --check`     | Sin errores de whitespace                                                                   |

Cobertura E2E: identidad y tres efectos sin errores JavaScript/consola; pausa; rutas públicas y empresariales; filtros; detalles; políticas de dos aprobaciones Production; diálogos sin mutación; cinco roles; estados GitHub y ejecución; Enterprise y cuotas; registro y contraseña coincidente; ausencia de peticiones de negocio y persistencia; login/carga/error; recuperación e invitación; tabs; foco móvil; responsive; movimiento reducido; ausencia de WebGL; salud HTTP real, reintento y rechazo de respuesta inesperada.

Las primeras pasadas detectaron y permitieron corregir una codificación incorrecta en la navegación, además de ajustar tipos y sincronización de los componentes externos. La suite final se ejecutó después de esas correcciones.

## 8. Evidencia visual y revisión inicial — registro histórico

La medición de rendimiento sobre el build compilado terminó en **0 FAIL y 2 WARN**, una advertencia de JavaScript por cada ancho. Se conservaron [los resultados completos](performance.json). Transferencia: 244,1 KiB a 1440 px y 243,5 KiB a 390 px; JavaScript analizado: 533,8 KiB, por encima del umbral recomendado de 450 KiB del checker. No se ocultó esta advertencia. Se cargaron dos archivos de fuentes (51,9 KiB), un contexto WebGL al inicio y ninguno al llegar al final. CLS mediano: 0,000 en ambos anchos. FCP/LCP mediano: 340 ms y 300 ms respectivamente, en tres cargas con WebGL deshabilitado para medir la CPU. Son mediciones locales de laboratorio, no métricas de usuarios reales ni garantía de rendimiento en otros equipos.

Se capturó la aplicación compilada con el navegador headless de las herramientas de diseño. No son resultados de despliegues ni datos de clientes reales:

- [Landing de escritorio](evidence/landing-desktop.png), ancho 1440 px y viewport de 900 px de alto.
- [Landing móvil](evidence/landing-mobile.png), viewport 390 × 844 px.
- [Dashboard](evidence/dashboard-desktop.png), viewport 1440 × 1440 px para incluir la navegación completa.
- [Detalle de solicitud](evidence/request-desktop.png), viewport 1440 × 1440 px para conservar la sidebar en una sola captura.

Las capturas de landing conservan la página completa y pueden mostrar un subtítulo en un punto intermedio de la escritura. Se inspeccionaron la composición, contraste, contenido de demostración y disposición de los controles; no se presentan como prueba de servicios empresariales activos.

También se capturó e inspeccionó la landing a 1024 × 768, 820 × 1180 y 768 × 1024 px. Esas capturas auxiliares permanecen en `.local/a2-visual/`, ignorada por Git; las cuatro evidencias principales se incluyen en esta carpeta de fase.

El chequeo adicional de la habilidad de diseño impone reglas de su propia plantilla (altura exacta por sección, componentes de su kit y vocabulario de titulares). Se corrigieron hallazgos aplicables como alineación, foco y contención del fondo. Resultado final: `GATE: OPEN 35 (rounds used up)`, tres rondas y cero waivers. Los 35 hallazgos abiertos se conservan individualmente en [visual-review.json](visual-review.json), con ubicación, explicación y sugerencia; no se presenta como una aprobación automática integral.

Entre las observaciones se incluyen alturas que no son múltiplos exactos de una pantalla, reglas sobre el contenedor raíz de React, interpretación de texto ASCII decorativo como contenido, diferencia de tamaños de tipografía y ausencia de las animaciones adicionales del kit. También pide sustituir el título «ReleaseVantra» y no reconoce varios encabezados españoles como nombres de sección; esas sugerencias no deben aplicarse automáticamente contra el brief. Se mantuvieron las tres animaciones aprobadas por el usuario y el contenido de demostración. No se instalaron fotografías ni efectos adicionales para satisfacer el checker.

La segunda ronda sobre el archivo estático se encontró con `/index.html`, que React Router trata como ruta desconocida; sus 17 observaciones correspondían a la página 404 y no se contaron como revisión válida de la landing. La tercera ronda se realizó sobre la raíz del preview Vite compilado, con HTTP 200 y la landing correcta. La evaluación final se conserva sin alterar el kit ni fabricar aprobaciones.

Voz editorial: español directo para equipos técnicos; funciones previstas descritas como tales. Paleta del usuario, pareja Geist/Geist Mono, hero centrado en tipografía alineada a la izquierda, GradientASCII como único fondo animado, TechText y TextType como efectos acordados. Sin fotografías, escenas 3D ni afirmaciones de clientes o estadísticas reales. Las métricas dentro del SaaS provienen del conjunto ficticio visible, no de analítica de producción.

## 9. Limitaciones y fases posteriores

- A2 es una presentación navegable. No implementa identidad, sesiones, RBAC, aislamiento real, bases de datos, seeders, cuotas transaccionales, facturación, GitHub App, webhooks, dispatch, Outbox ni motor de riesgo.
- El puntaje Enterprise y los logs son ejemplos fijos. Los repositorios y commits mostrados son ficticios.
- La única operación de datos real es la consulta de salud A1 desde configuración.
- La producción necesitará configurar fallback SPA para rutas profundas; Vite ya soporta la navegación local.
- No hay dominio canónico ni imagen social de producción configurados; el proyecto todavía no se publica.
- El acuerdo y los avisos de licencias se conservan. No se requieren fotos ni activos adicionales para usar este prototipo.
- No se modificó configuración ajena al repositorio ni se hicieron commits, pushes o despliegues.

## 10. Estado de los criterios A2

| Criterio                                     | Estado de implementación                              |
| -------------------------------------------- | ----------------------------------------------------- |
| Landing completa e identidad oscura          | Implementado; capturado en navegador                  |
| GradientASCII, TechText y TextType reales    | Adaptados e incluidos; ejecución y fallbacks probados |
| Navegación pública y formularios             | Implementados y probados                              |
| Layout empresarial y módulos representativos | Implementados y probados                              |
| Cinco roles y tres planes                    | Exploración visual en memoria                         |
| Componentes reutilizables                    | Compartidos por rutas y módulos                       |
| Responsive y alternativas accesibles         | Probados en los tamaños y condiciones indicados       |
| Demostración distinguida de datos reales     | Avisos y acciones conceptuales; sin persistencia      |
| Pruebas A1, nuevas A2 y compilación          | Aprobadas según la tabla de resultados                |
| Documentación técnica y acuerdo original     | Conservados y ampliados en `docs/fase_a2/`            |
| Exclusión de A3 y otras fases                | Respetada                                             |

La implementación funcional de A2 está entregada. La aprobación visual definitiva corresponde a la revisión del usuario; el chequeo adicional de plantilla no debe confundirse con un PASS ni con las pruebas del proyecto. No se avanzó a A3.
