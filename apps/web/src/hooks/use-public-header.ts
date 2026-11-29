import { useEffect, type RefObject } from 'react';

export function usePublicHeader(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const header = ref.current;
    if (!header) return;
    let last = window.scrollY;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      if (y <= 8) {
        clearTimeout(timer);
        header.dataset.scrollState = 'top';
      } else if (y < last || reduce.matches || header.dataset.menuOpen === 'true') {
        clearTimeout(timer);
        header.dataset.scrollState = 'docked';
      } else if (last <= 56 && y > 56) {
        clearTimeout(timer);
        header.dataset.scrollState = 'departing';
        timer = setTimeout(() => {
          header.dataset.scrollState = 'docked';
        }, 170);
      } else if (!header.dataset.scrollState) header.dataset.scrollState = 'docked';
      last = y;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    reduce.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener('scroll', schedule);
      reduce.removeEventListener('change', schedule);
    };
  }, [ref]);
}
