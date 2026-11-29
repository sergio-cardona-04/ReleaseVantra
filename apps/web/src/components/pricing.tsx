import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { plans } from '@/mocks/data';
import { Button } from '@/components/ui/button';

export function Pricing() {
  const [selected, setSelected] = useState('Team');
  return (
    <>
      <div className="pricing-grid">
        {plans.map((plan) => (
          <article
            className={`price-card ${plan.name === selected ? 'price-featured' : ''}`}
            data-selected={plan.name === selected}
            onPointerEnter={() => setSelected(plan.name)}
            onFocusCapture={() => setSelected(plan.name)}
            onClick={() => setSelected(plan.name)}
            onWheel={() => setSelected(plan.name)}
            key={plan.name}
          >
            <div className="price-heading">
              <h3>
                <button
                  className="plan-selector"
                  type="button"
                  aria-pressed={selected === plan.name}
                  onClick={() => setSelected(plan.name)}
                >
                  {plan.name}
                  <span aria-hidden="true">{selected === plan.name ? '✓' : '+'}</span>
                </button>
              </h3>
              {plan.name === 'Business' && (
                <span className="small-label">Para equipos en crecimiento</span>
              )}
            </div>
            <p className="price">
              US${plan.price}
              <span>/mes</span>
            </p>
            <p className="muted">Precio simulado · Sin cobros</p>
            <Button asChild variant={plan.name === selected ? 'default' : 'secondary'}>
              <Link to={`/register?plan=${plan.name}`}>Elegir {plan.name}</Link>
            </Button>
            <ul>
              {[
                [plan.users, 'usuarios'],
                [plan.projects, 'proyectos'],
                [plan.repos, 'repositorios'],
                [plan.runs, 'ejecuciones/mes'],
              ].map(([amount, label]) => (
                <li key={label}>
                  <Check size={15} aria-hidden="true" />
                  <span>
                    {amount === 'Sin cuota comercial'
                      ? `${label}: ${amount}`
                      : `${amount} ${label}`}
                  </span>
                </li>
              ))}
              <li>
                <Sparkles size={15} aria-hidden="true" />
                {plan.feature}
              </li>
            </ul>
          </article>
        ))}
      </div>
      <p className="pricing-note">
        Los límites corresponden a ejecuciones iniciadas por ReleaseVantra. Enterprise sigue sujeto
        a restricciones técnicas y de GitHub. Todos los planes son conceptuales.
      </p>
    </>
  );
}
