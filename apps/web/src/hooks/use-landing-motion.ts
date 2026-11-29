import { useLayoutEffect, type RefObject } from 'react';
import { useReducedMotion } from './use-motion';

const clamp = (value: number) => Math.max(0, Math.min(1, value));

// Native page scrolling drives the scenes; no wheel interception or document scroll manipulation.
export function useLandingMotion(ref: RefObject<HTMLElement | null>) {
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const sections = [...root.querySelectorAll<HTMLElement>('[data-scroll-scene]')];
    const reveals = [...root.querySelectorAll<HTMLElement>('[data-reveal]')].filter(
      (node) => !node.closest('.hero'),
    );
    let frame = 0;
    let alive = true;
    function measure() {
      frame = 0;
      if (!root) return;
      for (const section of sections) {
        const height = window.innerHeight;
        const stage = section.querySelector<HTMLElement>('.scene-stage');
        const list = section.querySelector<HTMLElement>('.process-timeline');
        const viewport = section.querySelector<HTMLElement>('.timeline-window');
        const wrap = stage?.querySelector<HTMLElement>('.wrap');
        if (stage && wrap) {
          const style = getComputedStyle(stage);
          // Measure the pinned composition even while the full timeline is in its static layout.
          const timelineHeight = parseFloat(
            getComputedStyle(section).getPropertyValue('--timeline-height'),
          );
          const timelineAdjustment =
            list && viewport
              ? Math.min(list.scrollHeight, timelineHeight) - viewport.clientHeight
              : 0;
          const needed =
            wrap.getBoundingClientRect().height +
            timelineAdjustment +
            parseFloat(style.paddingTop) +
            parseFloat(style.paddingBottom);
          section.toggleAttribute('data-static-scene', needed > height);
        }
        const travel =
          list && viewport ? Math.max(0, list.scrollHeight - viewport.clientHeight) : 0;
        if (list) section.style.setProperty('--timeline-travel', `${travel}px`);
        const rect = section.getBoundingClientRect();
        const staticScene = reduced || !stage || getComputedStyle(stage).position !== 'sticky';
        section.dataset.pinned = String(!staticScene);
        const progress = staticScene ? 1 : clamp(-rect.top / Math.max(1, rect.height - height));
        const timeline = section.hasAttribute('data-timeline');
        const count = timeline ? 5 : 3;
        const active = Math.min(count - 1, Math.floor(progress * count));
        section.dataset.sceneStep = String(active);
        section.style.setProperty('--scene-progress', String(progress));
        section.querySelectorAll<HTMLElement>('.sequence-step').forEach((step, index) => {
          step.dataset.active = String(index === active);
          if (timeline)
            step.style.setProperty(
              '--timeline-focus',
              String(
                staticScene ? 1 : 0.35 + 0.65 * clamp(1 - Math.abs(index - progress * (count - 1))),
              ),
            );
          step.style.setProperty(
            '--step-reveal',
            String(
              staticScene || index === 0 ? 1 : clamp((progress - index / count + 0.04) / 0.12),
            ),
          );
        });
        if (list && viewport) {
          list.style.setProperty('--timeline-offset', `${staticScene ? 0 : progress * travel}px`);
        }
      }
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      for (const node of reveals) {
        const heading = node.dataset.reveal === 'heading';
        const distance = heading ? 18 : 24;
        const previous = Number(node.style.getPropertyValue('--reveal-progress') || 1);
        // Remove our own translation from the measurement so it cannot feed back into progress.
        const top = node.getBoundingClientRect().top - (1 - previous) * distance;
        // Start after the block has entered the viewport, with content following its heading.
        const start = window.innerHeight * (heading ? 0.86 : 0.76);
        // The last blocks must finish entering even if the document ends before the normal threshold.
        const reachableTop = top + window.scrollY - maxScroll;
        const end = Math.min(start - 1, Math.max(start - window.innerHeight * 0.28, reachableTop));
        const pinnedScene = node.closest<HTMLElement>('[data-pinned="true"]');
        const sceneEntrance = pinnedScene
          ? clamp(1 - pinnedScene.getBoundingClientRect().top / (window.innerHeight * 0.1))
          : 0;
        const progress = reduced
          ? 1
          : Math.max(sceneEntrance, clamp((start - top) / (start - end)));
        node.style.setProperty('--reveal-progress', String(progress));
      }
      root.dataset.motionReady = 'true';
    }
    function schedule() {
      if (alive && !frame) frame = requestAnimationFrame(measure);
    }
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    void document.fonts.ready.then(schedule);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [ref, reduced]);
}
