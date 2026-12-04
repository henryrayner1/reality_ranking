import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const DURATION_MS = 220;
const EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

// Animates an element from its previous size to its new one whenever `key`
// changes (e.g. switching shows on the Ranking page), instead of letting it
// jump. A CSS transition can't do this: the element's size comes from its
// content, and CSS can't interpolate between two content-based sizes. So a
// ResizeObserver keeps the last settled size, and on a key change the new
// size is measured before paint and animated to with the Web Animations API.
// Its own min-/max-width are lifted for the duration so they can't clamp the
// animation; once it ends, the element goes back to sizing itself. `resizingClass` is set for the duration so CSS
// can hide scrollbars/overflow while the box is between sizes.
export function useAnimatedResize(
  ref: RefObject<HTMLElement | null>,
  key: unknown,
  { enabled = true, resizingClass = "is-resizing" }: { enabled?: boolean; resizingClass?: string } = {},
) {
  const lastSize = useRef<{ width: number; height: number } | null>(null);
  const animating = useRef(false);
  const lastKey = useRef(key);

  // Track the settled size between key changes (tab switches, episodes
  // opening, ...), so the next animation starts from what was on screen.
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (animating.current) return;
      const rect = el.getBoundingClientRect();
      lastSize.current = { width: rect.width, height: rect.height };
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enabled]);

  useLayoutEffect(() => {
    const el = ref.current;
    const keyChanged = lastKey.current !== key;
    lastKey.current = key;
    if (!enabled || !el) return;
    const rect = el.getBoundingClientRect();
    const from = lastSize.current;
    const to = { width: rect.width, height: rect.height };
    if (!keyChanged || !from || typeof el.animate !== "function") {
      lastSize.current = to;
      return;
    }
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || (Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1)) {
      lastSize.current = to;
      return;
    }
    const box = (s: { width: number; height: number }) => ({ width: `${s.width}px`, height: `${s.height}px` });
    animating.current = true;
    el.classList.add(resizingClass);
    // Lift the element's own min-/max-width (e.g. the Ranking panel's inline
    // min-width) once, rather than putting them in the keyframes: animating
    // them, even at a constant value, cost ~100ms a frame on Big Brother.
    const { minWidth, maxWidth } = el.style;
    el.style.minWidth = "0px";
    el.style.maxWidth = "none";
    // Only put back what's still ours: if React re-rendered a new min-width
    // meanwhile, keep that one.
    const restoreLimits = () => {
      if (el.style.minWidth === "0px") el.style.minWidth = minWidth;
      if (el.style.maxWidth === "none") el.style.maxWidth = maxWidth;
    };
    // A light fade-in too, so the new show's content doesn't just snap in.
    const animation = el.animate(
      [{ ...box(from), opacity: 0.55 }, { ...box(to), opacity: 1 }],
      { duration: DURATION_MS, easing: EASING },
    );
    const settle = (size: { width: number; height: number }) => {
      restoreLimits();
      animating.current = false;
      el.classList.remove(resizingClass);
      lastSize.current = size;
    };
    animation.onfinish = () => {
      const settled = el.getBoundingClientRect();
      settle({ width: settled.width, height: settled.height });
    };
    // Switched again mid-animation: start the next one from wherever this one
    // had got to, not from either end.
    return () => {
      if (animation.playState === "finished" || animation.playState === "idle") return;
      const current = el.getBoundingClientRect();
      animation.onfinish = null;
      animation.cancel();
      settle({ width: current.width, height: current.height });
    };
  }, [ref, key, enabled, resizingClass]);
}
