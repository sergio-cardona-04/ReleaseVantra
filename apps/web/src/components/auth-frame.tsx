import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/brand';
export function AuthFrame({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <main id="main" className="auth-page">
      <aside className="auth-story">
        <Brand />
        <div>
          <span className="eyebrow">De la versión al despliegue</span>
          <h2>
            Tu equipo.
            <br />
            Tus cambios.
            <br />
            <span className="muted">El mismo contexto.</span>
          </h2>
          <p>
            Una experiencia diseñada para que cada solicitud tenga una decisión y cada decisión, un
            registro.
          </p>
          <div className="auth-story-bottom">
            <ShieldCheck size={20} />
            <span>Cinco roles. Responsabilidades claras.</span>
          </div>
        </div>
        <span className="muted">ReleaseVantra · Cuenta y organizaciones</span>
      </aside>
      <div className="auth-content">
        <div className="auth-form-wrap">
          <p className="step-label">ReleaseVantra</p>
          <h1>{title}</h1>
          <p className="auth-intro">{intro}</p>
          {children}
        </div>
      </div>
    </main>
  );
}
