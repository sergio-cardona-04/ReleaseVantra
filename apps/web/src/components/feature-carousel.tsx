import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { features } from '@/mocks/features';
import { Button } from '@/components/ui/button';
import { useReducedMotion } from '@/hooks/use-motion';

export function FeatureCarousel() {
  const ref = useRef<HTMLUListElement>(null);
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [position, setPosition] = useState({ start: true, end: false, index: 0 });
  const update = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    const width = (node.firstElementChild?.getBoundingClientRect().width ?? 1) + 20;
    const next = {
      start: node.scrollLeft <= 2,
      end: reduced && node.scrollLeft >= node.scrollWidth - node.clientWidth - 2,
      index: Math.round(node.scrollLeft / width) % features.length,
    };
    setPosition((previous) =>
      previous.start === next.start && previous.end === next.end && previous.index === next.index
        ? previous
        : next,
    );
  }, [reduced]);
  useEffect(() => {
    const observer = new ResizeObserver(update);
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [update]);
  useEffect(() => {
    const node = ref.current;
    if (!node || reduced || paused) return;
    let frame = 0;
    let last = 0;
    let offset = node.scrollLeft;
    let loopWidth = 0;
    let visible = false;
    let hovered = node.matches(':hover');
    let focused = node.contains(document.activeElement);
    const run = (time: number) => {
      const delta = last ? Math.min(time - last, 50) : 0;
      last = time;
      if (loopWidth > 0) {
        offset = (offset + delta * 0.035) % loopWidth;
        node.scrollLeft = offset;
      }
      frame = requestAnimationFrame(run);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      offset = node.scrollLeft;
      if (visible && !hovered && !focused && !document.hidden) frame = requestAnimationFrame(run);
    };
    const onEnter = () => {
      hovered = true;
      sync();
    };
    const onLeave = () => {
      hovered = false;
      sync();
    };
    const onFocus = () => {
      focused = true;
      sync();
    };
    const onBlur = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node) || !node.contains(event.relatedTarget)) {
        focused = false;
        sync();
      }
    };
    const resize = new ResizeObserver(() => {
      const first = node.children[0] as HTMLElement | undefined;
      const repeated = node.children[features.length] as HTMLElement | undefined;
      loopWidth = first && repeated ? repeated.offsetLeft - first.offsetLeft : 0;
      sync();
    });
    resize.observe(node);
    const intersection = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        sync();
      },
      { threshold: 0.1 },
    );
    intersection.observe(node);
    node.addEventListener('pointerenter', onEnter);
    node.addEventListener('pointerleave', onLeave);
    node.addEventListener('focusin', onFocus);
    node.addEventListener('focusout', onBlur);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection.disconnect();
      node.removeEventListener('pointerenter', onEnter);
      node.removeEventListener('pointerleave', onLeave);
      node.removeEventListener('focusin', onFocus);
      node.removeEventListener('focusout', onBlur);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [reduced, paused]);
  function move(direction: number) {
    const node = ref.current;
    if (node) {
      setPaused(true);
      node.scrollBy({
        left: direction * ((node.firstElementChild?.getBoundingClientRect().width ?? 300) + 20),
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
  }
  return (
    <div
      className="feature-carousel"
      role="region"
      aria-roledescription="carrusel"
      aria-label="Funciones previstas de ReleaseVantra"
      data-autoplay={!reduced && !paused}
    >
      <div className="carousel-heading">
        <h2 data-reveal="heading">El contexto de tu equipo, en un lugar.</h2>
        <div className="carousel-controls" data-reveal="content">
          {!reduced && (
            <Button
              variant="secondary"
              size="icon"
              onClick={() => setPaused((value) => !value)}
              aria-label={paused ? 'Reanudar carrusel automático' : 'Pausar carrusel automático'}
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
            </Button>
          )}
          <Button
            variant="secondary"
            size="icon"
            onClick={() => move(-1)}
            disabled={position.start}
            aria-label="Funciones anteriores"
          >
            <ChevronLeft size={18} />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={() => move(1)}
            disabled={position.end}
            aria-label="Funciones siguientes"
          >
            <ChevronRight size={18} />
          </Button>
        </div>
      </div>
      <ul
        className="feature-track"
        data-reveal="content"
        ref={ref}
        onScroll={update}
        tabIndex={0}
        aria-label="Desplaza para explorar las funciones"
      >
        {[...features, ...(!reduced ? features : [])].map(({ icon: Icon, name, text }, index) => (
          <li
            key={`${name}-${index}`}
            aria-hidden={index >= features.length || undefined}
            inert={index >= features.length}
          >
            <Icon size={25} aria-hidden="true" />
            <h3>{name}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ul>
      <p className="carousel-position" data-reveal="content">
        {position.index + 1} / {features.length}
      </p>
    </div>
  );
}
