import { useEffect, useReducer, useState } from "react";

// URLs that have finished loading (or failed) in this tab. Module-level so a
// page that's already shown these photos doesn't show its loading circle
// again when it remounts or switches back to a show.
const settled = new Set<string>();

const loadImage = (url: string) => {
  const img = new Image();
  img.src = url;
  const done = () => { settled.add(url); };
  // decode() also waits for the image to be decoded, so the <img> elements
  // that use the same URL paint at once instead of a frame later.
  const loaded = typeof img.decode === "function"
    ? img.decode()
    : new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject();
      });
  // A broken image counts as done: waiting longer won't fix it.
  return loaded.then(done, done);
};

// True once every URL has loaded or failed, or after timeoutMs, so one slow
// or hanging image can't keep a page on its loading circle forever.
// Skipped under Vitest: jsdom never loads images, so every page test would
// otherwise sit on the loading circle until the timeout.
const SKIP = import.meta.env.MODE === "test";

export const useImagesPreloaded = (urls: (string | undefined)[], timeoutMs = 8000) => {
  const pending = SKIP ? [] : [...new Set(urls.filter((u): u is string => !!u))].filter((u) => !settled.has(u));
  const key = pending.join("\n");
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [timedOutKey, setTimedOutKey] = useState<string | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    Promise.all(key.split("\n").map(loadImage)).then(() => {
      if (!cancelled) rerender();
    });
    const timer = setTimeout(() => {
      if (!cancelled) setTimedOutKey(key);
    }, timeoutMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, timeoutMs]);

  return !key || timedOutKey === key;
};
