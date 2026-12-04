/**
 * Tells a person from a link scanner. Scanners (Meta's among them) open a page in a real
 * browser that claims to be a phone, then close it at once without touching it. A person
 * keeps the page on screen, scrolls, taps, clicks or types.
 */

/** Two seconds on screen counts as a person looking at the page. */
export const VISIBLE_MS = 2000;

/** Any one of these counts as a person, on the window. */
export const ENGAGEMENT_EVENTS = ["scroll", "pointerdown", "pointermove", "touchstart", "keydown"] as const;

interface Options {
  /** Where scroll, pointer, touch and key events arrive: the window. */
  target: EventTarget;
  /** The document, for whether the page is on screen. */
  doc: EventTarget & { visibilityState: DocumentVisibilityState };
  /** Called once, on the first sign of a person. */
  onEngaged: () => void;
  now?: () => number;
}

/**
 * Calls `onEngaged` once: after the page has been on screen for 2 seconds in all (time in a
 * background tab doesn't count), or on the first scroll, pointer, touch or key press, whichever
 * comes first. Returns a function that stops watching.
 */
export function watchEngagement({ target, doc, onEngaged, now = () => performance.now() }: Options): () => void {
  let engaged = false;
  let shownMs = 0;
  let shownSince: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const listenerOptions: AddEventListenerOptions = { passive: true, capture: true };

  const stop = () => {
    clearTimeout(timer);
    for (const type of ENGAGEMENT_EVENTS) target.removeEventListener(type, engage, listenerOptions);
    doc.removeEventListener("visibilitychange", onVisibility);
  };

  function engage() {
    if (engaged) return;
    engaged = true;
    stop();
    onEngaged();
  }

  function startShowing() {
    shownSince = now();
    timer = setTimeout(engage, Math.max(0, VISIBLE_MS - shownMs));
  }

  function onVisibility() {
    if (doc.visibilityState === "visible") {
      if (shownSince === null) startShowing();
    } else if (shownSince !== null) {
      clearTimeout(timer);
      shownMs += now() - shownSince;
      shownSince = null;
    }
  }

  for (const type of ENGAGEMENT_EVENTS) target.addEventListener(type, engage, listenerOptions);
  doc.addEventListener("visibilitychange", onVisibility);
  if (doc.visibilityState === "visible") startShowing();

  return stop;
}
