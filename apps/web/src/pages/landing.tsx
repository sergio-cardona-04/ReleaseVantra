import { useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  GitBranch,
  ShieldCheck,
  FileClock,
  Workflow,
  Layers3,
  Check,
  LockKeyhole,
  CircleDot,
  GitCommitHorizontal,
  GitPullRequest,
  SearchCheck,
} from 'lucide-react';
import { HeroEffects } from '@/components/react-bits/hero-effects';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/primitives';
import { FeatureCarousel } from '@/components/feature-carousel';
import { Pricing } from '@/components/pricing';
import { useLandingMotion } from '@/hooks/use-landing-motion';

const processSteps = [
  { label: 'Conectar', text: 'Autoriza los repositorios de tu organización.', icon: GitBranch },
  {
    label: 'Solicitar',
    text: 'Define versión, commit, ambiente y workflow.',
    icon: GitPullRequest,
  },
  { label: 'Aprobar', text: 'Revisa el cambio según las políticas del equipo.', icon: ShieldCheck },
  { label: 'Ejecutar', text: 'Sigue la ejecución y conserva su referencia.', icon: Workflow },
  { label: 'Auditar', text: 'Consulta la evidencia de cada decisión.', icon: SearchCheck },
];
const securitySteps = [
  {
    icon: ShieldCheck,
    title: 'Cinco roles definidos',
    text: 'Administración, desarrollo, aprobación, operación y auditoría con recorridos propios.',
  },
  {
    icon: LockKeyhole,
    title: 'Contexto por organización',
    text: 'Separación empresarial diseñada desde la estructura del producto.',
  },
  {
    icon: FileClock,
    title: 'Evidencia de las decisiones',
    text: 'Identidad, versión y acciones reunidas para reconstruir cada despliegue.',
  },
];

function ReleasePreview() {
  return (
    <div
      className="release-preview"
      role="img"
      aria-label="Demostración de Atlas API v2.4.0: solicitud, una de dos aprobaciones para Production y ejecución pendiente."
    >
      <div className="preview-toolbar">
        <span>
          <span className="window-dot" />
          ReleaseVantra / Solicitudes
        </span>
        <span>Demostración</span>
      </div>
      <div className="preview-body">
        <div className="preview-project">
          <span className="project-symbol">
            <Layers3 size={24} />
          </span>
          <div>
            <span className="muted">Astera Digital / Atlas API</span>
            <strong className="preview-title">Release v2.4.0</strong>
          </div>
          <Badge tone="warning">En revisión</Badge>
        </div>
        <div className="preview-ref">
          <span>
            <GitBranch size={15} />
            main
          </span>
          <span>
            <GitCommitHorizontal size={16} />
            <code>c8e4a21</code>
          </span>
          <span>Production</span>
        </div>
        <div className="preview-path">
          {[
            { label: 'Solicitud', description: 'Versión definida', icon: Check },
            { label: 'Aprobación', description: '1 de 2 revisiones', icon: CircleDot },
            { label: 'Ejecución', description: 'Esperando aprobación', icon: Workflow },
          ].map(({ label, description, icon: Icon }) => (
            <div className="sequence-step" key={label}>
              <span className="path-point">
                <span className="sequence-icon">
                  <Icon size={18} />
                </span>
                <i className="sequence-dot" />
              </span>
              <div className="sequence-copy">
                <strong>{label}</strong>
                <small>{description}</small>
              </div>
            </div>
          ))}
        </div>
        <div className="preview-foot">
          <ShieldCheck size={16} />
          <span>Production requiere dos aprobaciones.</span>
          <LockKeyhole size={14} />
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  const ref = useRef<HTMLElement>(null);
  useLandingMotion(ref);
  return (
    <main id="main" className="landing" ref={ref}>
      <section className="hero" data-reveal-section>
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <p className="hero-eyebrow" data-reveal="heading">
              GOBERNANZA DE VERSIONES PARA EQUIPOS
            </p>
            <HeroEffects />
            <p className="hero-description" data-reveal="content">
              Versiones, aprobaciones y GitHub Actions.
              <br />
              Un lugar para decidir qué llega a producción.
            </p>
            <div className="button-row" data-reveal="content">
              <Button asChild>
                <Link to="/register">Comenzar gratis</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section
        id="features"
        className="scroll-scene release-scene"
        data-scroll-scene
        data-reveal-section
      >
        <div className="scene-stage">
          <div className="wrap">
            <div className="section-head" data-reveal="heading">
              <div>
                <p className="eyebrow">Visibilidad sobre cada cambio</p>
                <h2>
                  Tu próxima versión.
                  <br />
                  Con el contexto completo.
                </h2>
              </div>
              <p>
                Explora la experiencia prevista. Las funciones empresariales se conectarán en fases
                posteriores.
              </p>
            </div>
            <div data-reveal="content">
              <ReleasePreview />
            </div>
          </div>
        </div>
      </section>
      <section className="landing-section feature-carousel-section" data-reveal-section>
        <div className="wrap">
          <FeatureCarousel />
        </div>
      </section>

      <section
        id="process"
        className="scroll-scene process-scene"
        data-scroll-scene
        data-timeline
        data-reveal-section
      >
        <div className="scene-stage">
          <div className="wrap">
            <div className="process-heading" data-reveal="heading">
              <p className="eyebrow">Un proceso, de principio a fin</p>
              <h2>Cada despliegue tiene una historia.</h2>
              <p className="section-intro">
                La experiencia prevista une el cambio, la decisión y su resultado.
              </p>
            </div>
            <div className="timeline-window" data-reveal="content">
              <ol className="process-timeline">
                {processSteps.map(({ label, text, icon: Icon }, index) => (
                  <li className="sequence-step" key={label}>
                    <span className="timeline-marker">
                      <Icon size={22} />
                    </span>
                    <div>
                      <span className="timeline-step-number">0{index + 1}</span>
                      <h3>{label}</h3>
                      <p>{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="commit-reference" data-reveal="content">
              <GitCommitHorizontal size={18} />
              <code>c8e4a21</code>
              <span>Atlas API / v2.4.0 / Production</span>
            </div>
          </div>
        </div>
      </section>

      <section id="github" className="landing-section integration-section" data-reveal-section>
        <div className="wrap integration-stack">
          <div data-reveal="heading">
            <p className="eyebrow">Tu código sigue en GitHub</p>
            <h2>
              GitHub Actions.
              <br />
              Con una decisión antes.
            </h2>
          </div>
          <div className="integration-copy" data-reveal="content">
            <p>
              La futura GitHub App permitirá autorizar repositorios y workflows. ReleaseVantra
              reunirá solicitudes, aprobaciones y seguimiento.
            </p>
            <p className="muted">
              En A2 puedes recorrer los estados de conexión con datos de demostración.
            </p>
            <Button asChild variant="secondary">
              <Link to="/app/integrations/github">Ver integración de ejemplo</Link>
            </Button>
          </div>
          <div
            className="integration-diagram"
            data-reveal="content"
            role="img"
            aria-label="Integración prevista: GitHub App conecta repositorios autorizados con las solicitudes, aprobaciones y ejecuciones de ReleaseVantra."
          >
            <div className="diagram-node">
              <GitBranch size={28} />
              <strong>GitHub</strong>
              <span>Repositorios autorizados</span>
            </div>
            <div className="diagram-connector">
              <span />
              <LockKeyhole size={19} />
              <span />
            </div>
            <div className="diagram-node">
              <Workflow size={28} />
              <strong>ReleaseVantra</strong>
              <span>Solicitud · Aprobación · Ejecución</span>
            </div>
            <span className="diagram-caption">GitHub App · Integración prevista</span>
          </div>
        </div>
      </section>

      <section
        id="security"
        className="scroll-scene security-scene"
        data-scroll-scene
        data-reveal-section
      >
        <div className="scene-stage">
          <div className="wrap">
            <div className="section-head" data-reveal="heading">
              <div>
                <p className="eyebrow">Responsabilidades claras</p>
                <h2>
                  La seguridad forma
                  <br />
                  parte del plan.
                </h2>
              </div>
              <p>
                Estos controles están previstos para fases posteriores. La navegación de esta
                demostración no aplica autorización real.
              </p>
            </div>
            <div className="security-sequence" data-reveal="content">
              {securitySteps.map(({ icon: Icon, title, text }, index) => (
                <article className="sequence-step" key={title}>
                  <div className="security-step-top">
                    <span className="path-point">
                      <span className="sequence-icon">
                        <Icon size={26} />
                      </span>
                      <i className="sequence-dot" />
                    </span>
                    <span className="security-index">0{index + 1}</span>
                  </div>
                  <div className="sequence-copy">
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </article>
              ))}
            </div>
            <div className="role-strip" data-reveal="content">
              {['ADMIN', 'DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR'].map((role) => (
                <span key={role}>{role}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" className="landing-section" data-reveal-section>
        <div className="wrap">
          <div className="section-head" data-reveal="heading">
            <div>
              <p className="eyebrow">Un plan para cada equipo</p>
              <h2>
                Empieza con Team.
                <br />
                Explora lo que sigue.
              </h2>
            </div>
            <p>
              Compara límites y capacidades previstas. Los precios son simulados y no se realizan
              pagos.
            </p>
          </div>
          <div data-reveal="content">
            <Pricing />
          </div>
        </div>
      </section>
      <section className="landing-section closing-section" data-reveal-section>
        <div className="wrap">
          <div data-reveal="heading">
            <p className="eyebrow">El siguiente paso de tu equipo</p>
            <h2>
              El control de tus versiones
              <br />
              empieza aquí.
            </h2>
          </div>
          <div data-reveal="content">
            <p>Recorre el registro de una organización o entra a conocer la demostración.</p>
            <div className="button-row">
              <Button asChild>
                <Link to="/register">Comenzar gratis</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link to="/app">Explorar demostración</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
