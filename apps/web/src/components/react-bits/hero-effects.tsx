import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/hooks/use-motion';

const GradientASCII = lazy(() => import('./gradient-ascii'));
const TechText = lazy(() => import('./tech-text'));
const TextType = lazy(() => import('./text-type'));
const subtitle = 'Controla cada versión.';

export function HeroEffects() {
  const reduced = useReducedMotion();
  const [settled, setSettled] = useState(false);
  const [visible, setVisible] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting)),
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), 4600);
    return () => clearTimeout(timer);
  }, []);
  const staticMode = reduced || !visible;
  return (
    <div ref={ref} className="hero-effects" data-settled={settled || reduced}>
      <div className="hero-background" aria-hidden="true">
        <div className="ascii-static">
          {Array.from({ length: 16 }, (_, i) => (
            <div key={i}>{' . : + * # @ + : . '.repeat(12)}</div>
          ))}
        </div>
        {!staticMode && (
          <Suspense fallback={null}>
            <GradientASCII
              colors={['#222222', '#555555', '#93C5FD', '#F3F4F6']}
              shape="horizon"
              characters=" .:+*#@"
              cellSize={20}
              density={0.55}
              glyphOpacity={0.65}
              gradientOpacity={0.55}
              glow={0.12}
              flicker={settled ? 0 : 0.08}
              flow={0.25}
              speed={settled ? 0 : 0.35}
              grain={0}
              mouseInteraction={false}
              clickEffect="none"
              dpr={1}
              intro={!settled}
            />
          </Suspense>
        )}
      </div>
      <div className="hero-wordmark">
        <h1>ReleaseVantra</h1>
        {!reduced && (
          <Suspense fallback={null}>
            <div className="tech-layer" aria-hidden="true">
              <TechText
                text="ReleaseVantra"
                fontSize="inherit"
                fontWeight={600}
                align="center"
                intro="metrics"
                introDuration={1.6}
                reveal="letter"
                draggable={false}
                clickKick={false}
                labels={false}
                guides={false}
                selection={false}
                specks={4}
                sweep={false}
                color="#FFFFFF"
                accentColor="#93C5FD"
              />
            </div>
          </Suspense>
        )}
      </div>
      <div className="hero-subtitle">
        {staticMode ? (
          <span>{subtitle}</span>
        ) : (
          <Suspense fallback={<span>{subtitle}</span>}>
            <TextType
              text={subtitle}
              typingSpeed={55}
              pauseDuration={2200}
              deletingSpeed={35}
              typeEffect="fade"
              cursorStyle="bar"
              mistakes={0}
              loop={false}
              showCursor={!settled}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
