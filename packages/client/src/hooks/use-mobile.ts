import { atom } from "jotai";
import { useSyncExternalStore } from "react";

/**
 * Tailwind's `md` breakpoint, 900px, which `routes/globals.css` declares with
 * `@theme static` so it is a variable at runtime as well as a compile-time
 * variant. Everything that changes shape at that width reads this one value:
 * the editor's columns and its phone layout, the shell's inset, border, radius
 * and clip, the status strip's safe-area offset, the canvas handles' touch
 * targets, and this hook.
 *
 * The fallback is the same value, for a document that has not loaded the
 * stylesheet.
 */
const DEFAULT_BREAKPOINT = "56.25rem";

let desktopQuery: MediaQueryList | undefined;

/**
 * One `MediaQueryList` for the whole app, because `useSyncExternalStore` asks
 * for the current value on every render and a `getComputedStyle` there would be
 * a style resolution per render. A breakpoint cannot change after the
 * stylesheet has loaded, and `matches` stays live on its own.
 */
function getDesktopQuery(): MediaQueryList {
  if (!desktopQuery) {
    const breakpoint = getComputedStyle(document.documentElement)
      .getPropertyValue("--breakpoint-md")
      .trim();
    desktopQuery = window.matchMedia(
      `(min-width: ${breakpoint || DEFAULT_BREAKPOINT})`
    );
  }
  return desktopQuery;
}

function subscribe(onViewportChange: () => void) {
  const query = getDesktopQuery();
  query.addEventListener("change", onViewportChange);
  return () => query.removeEventListener("change", onViewportChange);
}

/**
 * Whether the viewport is below `md` right now: `useIsMobile`'s snapshot, and
 * the same answer for code that runs outside render, such as a camera placement.
 */
export function isMobileViewport(): boolean {
  return !getDesktopQuery().matches;
}

/**
 * Whether the viewport is narrow enough to be treated as mobile.
 *
 * The viewport is a store that lives outside React, which is what
 * `useSyncExternalStore` is for: React reads the current width whenever it
 * needs to render, so there is no first render that reports the wrong answer
 * and no state to keep in step with the media query. Sampling and subscribing
 * go through the same query, so the two cannot disagree at a width that lands
 * between them.
 */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, isMobileViewport);
}

/**
 * Counts changes of the `md` query while an atom reading it is mounted, and
 * counts one more on mounting, since the width may have changed unwatched.
 */
const viewportChangeAtom = atom(0);
viewportChangeAtom.onMount = (setChanges) => {
  const changed = () => setChanges((changes) => changes + 1);
  changed();
  return subscribe(changed);
};

/**
 * Whether the viewport is below `md`, for atoms that choose between the phone
 * and the desktop editor. It follows the media query while anything reading
 * it is mounted.
 */
export const isMobileViewportAtom = atom((get) => {
  get(viewportChangeAtom);
  return isMobileViewport();
});
