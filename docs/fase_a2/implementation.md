# Implementación A2 — Diseño y navegación

Entrega inicial: 24 de noviembre de 2026, `feat/002-fase-a2`. Correcciones de landing: 29 de noviembre de 2026, `fix/003-arreglos-landing`.

## Alcance y referencias

Se implementó el prototipo visual sobre el monorepositorio A1. La referencia funcional es [el acuerdo original](ReleaseVantra_A2_Planeacion_Actualizada_v1.1.md), conservado sin modificaciones. Se revisaron el README, desarrollo, requisitos, arquitectura e informe A1, las pruebas y los tres adjuntos originales de React Bits. La arquitectura A1 está en `docs/fase_a1/architecture.md`; el archivo `docs/architecture.md` mencionado en el prompt ya no existe después de la organización por fases.

El prompt técnico A2 recibido autoriza la implementación y sustituye la indicación histórica del acuerdo de esperar ese prompt. No se cambió la arquitectura backend ni se avanzó a A3. Durante las revisiones se mantuvieron los cambios sin commit ni push; una instrucción posterior del usuario autoriza publicarlos e integrar `fix/003-arreglos-landing` en `main`, tanto remoto como local. No se añaden despliegues ni servicios cloud.

La referencia de la casa modular se utiliza para la composición, espacio y contraste. No se copian su tema, ilustración ni texto. El hero se concentra en la marca y los tres efectos suministrados; la representación del producto aparece después como solicitud ilustrativa.

## Estructura

```text
apps/web/
├── components.json                 # Convenciones shadcn/ui
├── public/favicon.svg              # Símbolo propio
└── src/
    ├── app.tsx                     # Router y metadatos por ruta
    ├── main.tsx                    # Fuentes locales y entrada
    ├── styles.css                  # Tokens, layouts y responsive
    ├── landing.css                 # Jerarquía y escenas reversibles de landing
    ├── layouts/
    │   ├── public-layout.tsx
    │   └── app-layout.tsx
    ├── components/
    │   ├── ui/                     # Button, primitives, Dialog y Tabs
    │   ├── react-bits/             # Tres fuentes adaptadas + hero-effects
    │   ├── workspace/              # Encabezado y tabla compartidos
    │   ├── brand.tsx
    │   ├── data-table.tsx
    │   ├── demo-action.tsx
    │   ├── form-fields.tsx
    │   ├── feature-carousel.tsx
    │   ├── health-status.tsx
    │   └── pricing.tsx
    ├── hooks/                      # Movimiento reducido, foco, navbar y scroll de landing
    ├── lib/                        # Navegación, cn y cliente HTTP A1
    ├── mocks/                      # Datos tipados y contexto en memoria
    └── pages/
        ├── landing.tsx
        ├── public-pages.tsx
        ├── auth.tsx
        ├── workspace.tsx           # Selección de módulo visual
        └── workspace/              # Dashboard, proyectos, solicitudes,
                                   # ejecuciones, GitHub, miembros,
                                   # inteligencia, suscripción y estructura
tests/e2e/
├── intro.spec.ts                   # Cobertura A1 preservada en ajustes
├── a2.spec.ts                      # Presentación, navegación y flujos A2
├── a2-states.spec.ts               # Invitación, estados y foco móvil
├── landing-motion.spec.ts          # Escenas, carrusel, navbar y selección de planes
├── landing-regressions.spec.ts     # Inicio, marca estable, autoplay y aparición reversible
└── landing-reload.spec.ts          # Carga/recarga desde distintas secciones y anclas previas
docs/
├── third-party-notices.md
└── fase_a2/
    ├── ReleaseVantra_A2_Planeacion_Actualizada_v1.1.md
    ├── implementation.md
    └── a2-report.md
```

## Sistema de diseño

Dirección: Dark Minimalist Enterprise. Negro predominante, blancos, grises y azul claro moderado. Las variables semánticas están centralizadas en `styles.css` y expuestas mediante `@theme inline` de Tailwind 4.

| Token              | Valor     | Uso                            |
| ------------------ | --------- | ------------------------------ |
| `--background`     | `#090909` | Fondo principal                |
| `--surface`        | `#171717` | Superficies                    |
| `--surface-subtle` | `#101010` | Paneles y áreas secundarias    |
| `--foreground`     | `#FFFFFF` | Texto principal                |
| `--muted`          | `#A3A3A3` | Metadatos y texto secundario   |
| `--border`         | `#303030` | Contornos                      |
| `--accent`         | `#93C5FD` | Foco y selección               |
| `--success`        | `#86D9A6` | Éxito ilustrativo o salud real |
| `--danger`         | `#FCA5A5` | Error y rechazo                |
| `--warning`        | `#E9C281` | Pendiente y advertencia        |

Geist Variable y Geist Mono Variable se distribuyen localmente mediante Fontsource. No se hacen peticiones a Google Fonts. La segunda familia se usa en commits, logs y referencias. Botones, controles, contornos y esquinas comparten reglas; no hay sombras decorativas ni animaciones de tablas.

La base shadcn/ui usa Button con CVA, composición Slot y `cn` (`clsx` + `tailwind-merge`), Dialog de Radix, DropdownMenu de Radix y Tabs con navegación por teclado de Radix. Los campos, tarjetas, tablas, alertas, badges, progreso, estados vacíos y skeletons son componentes ligeros del mismo sistema. `components.json` permite continuar incorporando componentes con los alias existentes. Lucide aporta los iconos de interfaz.

## React Bits

Se extrajeron las implementaciones completas de los adjuntos originales, se conservaron sus algoritmos y estilos y se añadieron interfaces de props y tipos internos. No se usaron `any`, `@ts-nocheck` ni excepciones globales de TypeScript o lint.

| Componente    | Implementación conservada                                                  | Adaptaciones                                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GradientASCII | Shader WebGL2, rampas Oklab, atlas de glifos, render targets y composición | Paleta aprobada, DPR 1 en hero, máximo 30 fps, sin interacción ni clic, uniforms ausentes como `null`, detección de contexto perdido y sincronización de props mediante efecto |
| TechText      | Canvas 2D, métricas de glifos, sprites, revelación y entrada `metrics`     | Marca exacta centrada, sin arrastre, kick, etiquetas ni barrido continuo; título HTML accesible como respaldo; marca de primer render para alternar el respaldo                |
| TextType      | Secuencia de grafemas, borrado, efectos por carácter y cursor GSAP         | Props tipadas, transiciones de estado diferidas, JSX compatible con las reglas de refs de React 19, sin errores intencionales; movimiento reducido realmente estático          |

Los componentes se cargan por `React.lazy`. `hero-effects.tsx` aplica `prefers-reduced-motion` con suscripción a cambios. El fondo se suspende fuera de la primera pantalla y se congela a los 4,6 segundos, sin botón de pausa. TechText permanece montado: termina su introducción sin sustituirse por un título de otras medidas. Su tamaño hereda la misma variable CSS que el h1 de respaldo; su propio observador suspende el dibujo fuera de pantalla. TextType escribe una sola frase y después oculta el cursor. El texto esencial es HTML. El fondo tiene una alternativa ASCII estática siempre disponible y no intercepta eventos. Los efectos no aparecen en el área empresarial.

Únicamente TextType necesita GSAP. GradientASCII utiliza WebGL nativo y TechText Canvas 2D, sin Three.js ni motores adicionales. Los [avisos de terceros](../third-party-notices.md) conservan las licencias de React Bits y shadcn/ui y las referencias de GSAP y fuentes.

## Rutas

React Router 7 mantiene navegación del navegador, enlaces, historial y carga directa de rutas en Vite. El servidor de producción futuro necesitará reescritura SPA a `index.html`; no se implementó infraestructura de publicación.

| Ruta pública             | Contenido                                                             |
| ------------------------ | --------------------------------------------------------------------- |
| `/`                      | Hero, características, proceso, GitHub, seguridad, planes y CTA       |
| `/features`              | Capacidades previstas                                                 |
| `/pricing`               | Team, Business y Enterprise                                           |
| `/login`                 | Correo, contraseña visible/oculta y estado de carga/error conceptual  |
| `/register`              | Administrador: nombre, apellidos, correo y confirmación de contraseña |
| `/register/organization` | Organización, slug, sector, descripción, plan y resumen conceptual    |
| `/forgot-password`       | Recuperación conceptual; no envía correo                              |
| `/invite/demo`           | Invitación ilustrativa; cuenta existente o nueva                      |
| `/invite/:token`         | Estado caducado/inválido para valores distintos de `demo`             |
| `/docs`                  | Índice de documentación y referencia al repositorio                   |
| Ruta desconocida         | Página 404 identificable                                              |

| Ruta empresarial           | Contenido                                            |
| -------------------------- | ---------------------------------------------------- |
| `/app`                     | Métricas, ejecuciones, pendientes y actividad        |
| `/app/projects`            | Filtro por nombre y ambiente                         |
| `/app/projects/:id`        | Repositorio, versión y workflow conceptual           |
| `/app/versions`            | Versiones y commits                                  |
| `/app/requests`            | Solicitudes y filtros                                |
| `/app/requests/new`        | Preparación conceptual de una solicitud              |
| `/app/requests/:id`        | Commit, ambiente, workflow, aprobaciones e historial |
| `/app/approvals`           | Bandeja de pendientes                                |
| `/app/executions`          | Resultados de ejemplo y siete estados explorables    |
| `/app/incidents`           | Estado vacío y recorrido conceptual                  |
| `/app/audit`               | Eventos ilustrativos por organización                |
| `/app/integrations/github` | Seis estados de conexión, repositorios y workflows   |
| `/app/members`             | Consumo de miembros e invitación conceptual          |
| `/app/subscription`        | Cuotas, planes y comparación                         |
| `/app/policies`            | Production: dos aprobaciones Astera, una FaroWare    |
| `/app/intelligence`        | Bloqueo visual por plan y riesgo fijo Enterprise     |
| `/app/settings`            | Contexto, salud real de API y estados visuales       |

El layout empresarial incluye sidebar agrupada, organización activa, contexto superior, usuario conceptual, menú desplegable y selector de rol/plan. El menú por rol es una ayuda UX: no aplica seguridad. Las rutas no incluidas en el recorrido de un rol muestran una explicación de permiso visual, no un 403 del backend.

## Flujos y datos

Administrador → organización → plan → resumen conceptual. Las contraseñas son campos no controlados, se validan en el formulario y se descartan al cambiar de pantalla. No se guardan en estado compartido, almacenamiento web ni backend. La organización escrita permanece en memoria local del formulario mientras se revisa el recorrido, sin crear entidades.

Miembros → correo/rol → vista previa → `/invite/demo` → cuenta existente/nueva. No se crean tokens ni enlaces temporales funcionales. `demo` es una ruta fija de ejemplo. Los textos explican el vencimiento, uso único, verificación de correo y comprobación futura de cuotas. FaroWare tiene el cupo Team completo y bloquea continuar con la invitación conceptual.

Los datos tipados de Astera Digital (Business, siete usuarios) y FaroWare Systems (Team, cinco usuarios) viven en `mocks/data.ts`. Proyectos, solicitudes, ejecuciones, métricas y auditoría se filtran en el cliente por organización de demostración. El selector se reinicia al recargar. El puntaje Enterprise es un ejemplo fijo, sin algoritmo. Los nombres técnicos y referencias son ficticios, no repositorios consultados en GitHub.

La única consulta de datos real se mantiene en `lib/health.ts`, hacia `/api/health` desde ajustes. Se preservan cancelación, timeout, validación del JSON y reintento de A1. La salud del proceso no demuestra que GitHub, una base de datos o la autorización estén operativos.

## Accesibilidad y responsive

### Ajustes de navegación pública — `fix/003-arreglos-landing`

La navbar pública está fija al borde superior. Al superar los primeros 56 px bajando realiza una salida y regreso breves; al subir permanece visible. Su fondo es transparente salvo cuando está abierto el menú hamburguesa, que lo vuelve negro con una transición sutil. Conserva los enlaces existentes. Con movimiento reducido se omite la salida.

Los enlaces de navbar y menú móvil comparten una escala de texto de 1,035, un subrayado de un píxel que crece desde el centro y un brillo tenue. El hover se aplica a punteros precisos y el foco de teclado ofrece el mismo estado visual, con su contorno accesible. La transformación no cambia el espacio reservado para el texto ni desplaza enlaces vecinos.

El menú móvil se rediseñó como panel oscuro con secciones de producto y cuenta, referencias numéricas, descripciones secundarias y chevrons. El icono hamburguesa se transforma en cruz. El panel usa opacidad y desplazamiento vertical breve al abrirse y cerrarse; permanece montado para permitir la salida. Cerrado, tiene `inert`, `aria-hidden`, visibilidad oculta y no intercepta interacciones. No se utilizan temporizadores de desmontaje, por lo que es posible invertir la transición con clics rápidos.

Se conserva el cierre con Escape y navegación, contención/restauración del foco y bloqueo de scroll. Al ampliar a escritorio (1024 px), el estado abierto se cierra y libera el scroll. El panel tiene desplazamiento propio en pantallas de poca altura. Con movimiento reducido se eliminan las transiciones y los desplazamientos, manteniendo los estados de interacción y el cambio instantáneo del icono.

Las capturas y mediciones de la entrega inicial documentadas en el informe A2 son evidencia histórica; no representan esta navbar actualizada. Las comprobaciones de esta corrección se registran en el mismo informe, sin crear carpetas de documentación nuevas.

### Composición y movimiento de la landing — 29 de noviembre de 2026

La referencia de jerarquía es [GitHub Actions](https://github.com/features/actions?locale=es-419), sin copiar sus textos ni estilos. El hero tiene un bloque compacto, centrado horizontalmente y situado por debajo del centro vertical, con marca de 40–72 px, subtítulo de 24–36 px y cuerpo de 16–18 px. Sus márgenes y alturas dejan espacio al CTA dentro del primer viewport, incluso a 320 × 568 px. Los títulos de sección usan 32–48 px y un único color. Se retiraron la línea azul del eyebrow, «Explorar funciones», el aviso de prototipo del hero, su banda inferior y la marca gigante de cierre. Los avisos de demostración dentro del producto se conservan para identificar los datos ficticios.

Cada sección revela primero el título y después sus componentes. `use-landing-motion.ts` inicializa las medidas antes de pintar y calcula la aparición a partir de la posición real de cada bloque en el viewport, descontando su propia transformación. Así no termina la entrada cuando el contenido todavía está fuera de pantalla. Un listener pasivo y `requestAnimationFrame` actualizan el progreso; al subir se ocultan progresivamente. No se intercepta la rueda ni se cambia el scroll del usuario. Solicitud y seguridad duran 260svh. La línea del tiempo permanece fija solo durante el recorrido real de su lista (224 px en escritorio con la tipografía actual), en lugar de ocupar 340svh.

El inicio de las entradas se retrasó para hacerlas perceptibles: los títulos empiezan al alcanzar el 86 % de la altura visible y los componentes al 76 %, con un recorrido de aparición del 28 % del viewport. En las escenas fijas, la entrada completa se asegura al llegar al punto de fijación para mantener legibles también sus notas inferiores. En el hero, el título tiene 100 ms de espera y el contenido 320 ms, con 650 ms de duración para este último. Se conserva la inversión al subir y la alternativa sin movimiento.

El recorrido se acorta para los últimos bloques cuando no queda suficiente scroll en el documento, de modo que la sección de cierre termine de aparecer al llegar al final.

- Solicitud: tres puntos; inicialmente solo se muestra el primer paso. El brillo acompaña el paso activo y aparecen icono y texto de aprobación y ejecución en orden, conservando los anteriores mientras se avanza.
- Funciones: carrusel horizontal automático y continuo a 35 px/s, con repetición visual sin anunciar duplicados a lectores de pantalla. Se pausa con hover, foco, control de pausa, pestaña oculta o fuera de pantalla. Los botones y el desplazamiento manual siguen disponibles; los botones manuales detienen el autoplay. Con movimiento reducido se muestran solo las seis tarjetas originales sin autoplay. Se conserva el hover de borde e icono.
- Proceso: ventana vertical sobre cinco hitos. La lista se desplaza un píxel por cada píxel de scroll durante la fijación, con énfasis interpolado entre hitos. Un gesto fuerte atraviesa la escena sin esperas, umbrales artificiales ni captura de rueda. La referencia del commit es una línea compacta.
- GitHub: título uniforme, explicación y después diagrama de integración prevista.
- Seguridad: revelación progresiva propia sobre tres paneles, con roles debajo.
- Planes: Team seleccionado inicialmente; hover, foco, clic y rueda dentro de otra tarjeta cambian el destacado. Los tres nombres usan el mismo color. Es selección visual, sin compra ni persistencia.

En viewports de hasta 720 px de altura las escenas dejan de fijarse y muestran todos sus pasos para evitar recortes. También se comprueba la altura real de cada composición: si no cabe, pasa a flujo normal y recupera la fijación cuando vuelve a disponer de espacio. Con `prefers-reduced-motion` desaparecen los desplazamientos y las revelaciones: títulos y componentes permanecen visibles, y el carrusel se mueve sin suavizado. Si no se inicializa el hook de movimiento, el contenido conserva su visibilidad.

La restauración automática de scroll del navegador se desactiva al arrancar. Al abrir o recargar `/`, `main.tsx` elimina el fragmento anterior (`#features`, `#github`, etc.) antes de crear `BrowserRouter`, conservando los parámetros de búsqueda y el estado de historial. Así la landing inicia en el hero incluso si la dirección todavía contenía un ancla de una visita anterior. No se añaden entradas al historial ni se aplican correcciones periódicas de scroll después de arrancar. Los enlaces del menú a secciones siguen funcionando durante la navegación interna; una carga completa de esas direcciones vuelve al banner, como pidió el usuario.

`RouteEffects` coloca las rutas sin ancla en el inicio antes de pintar y cancela cualquier frame de navegación a un ancla que quede pendiente al cambiar de ruta. Se evita el ajuste automático de anclaje de scroll dentro de la landing mientras cambian las medidas por fuentes o escenas. La restauración desde la caché del navegador a `/` sin ancla también vuelve al inicio.

Para los enlaces internos a secciones, la navegación espera `document.fonts.ready` y dos frames de estabilización del layout antes de posicionar el destino. Si se cambia de ruta durante esa espera, se cancela la navegación anterior. Esto evita desalineaciones cuando las fuentes tardías cambian la altura de las secciones anteriores al destino.

### Comportamiento compartido

- Enlace inicial para saltar al contenido, `lang=es`, títulos por ruta y estructura de encabezados.
- Foco visible, controles con etiquetas, errores asociados con `aria-describedby` y foco al primer campo inválido.
- Estados con texto e iconos; nunca solo color.
- Diálogos y menú de usuario con Radix: foco, Escape y retorno al activador.
- Navegación móvil con foco contenido, cierre con Escape, bloqueo del fondo y restauración de foco; sidebar cerrada marcada `inert`.
- Sidebar fija en escritorio y desplegable bajo 1024 px. Formularios y paneles pasan a una columna. Tablas conservan scroll en su propio contenedor enfocable, sin desbordar la página.
- Comprobación automatizada a 320, 390, 768, 820 y 1440 px, además de capturas de navegador.
- Introducción finita del hero y alternativa estática ante movimiento reducido o falta de soporte gráfico; escenas completas sin fijación en movimiento reducido o pantallas de poca altura.

Esto no sustituye una auditoría exhaustiva WCAG con lectores de pantalla y dispositivos físicos. Los detalles de ejecución, capturas, resultados y límites están en [el informe A2](a2-report.md).

## Integración futura

A3 añadirá persistencia; A4 identidad, membresías, autorización y aislamiento real; A5–A9 servicios empresariales, GitHub y auditoría; A10 conectará estas vistas con APIs. Los módulos de presentación y mocks están separados del cliente HTTP para sustituir los datos sin reescribir layouts ni controles. Ningún diálogo de A2 afirma una operación real completada.
