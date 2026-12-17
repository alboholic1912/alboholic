"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { LngLatBoundsLike, Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadMapLibre, type MapLibre } from "@/lib/maplibre";
import type { Battle } from "@/lib/content/public";
import { isDesktop, PANEL_SPACE, PEEK_FRACTION, placeOf, DESKTOP_QUERY, yearLabel } from "./layout";
import { HOME_BOUNDS, MAP_LABELS, MAP_STYLE, MAX_BOUNDS } from "./mapStyle";
import styles from "./MapCanvas.module.css";

// Start fetching MapLibre as soon as this file reaches the browser, not after the page has hydrated.
if (typeof window !== "undefined") loadMapLibre().catch(() => {});

/** How close the map moves in on a selected battle, unless the reader is already closer. */
const FOCUS_ZOOM = 8.6;
/** Framing a set of battles never zooms in further than this, so one lone pin keeps its surroundings. */
const FRAME_MAX_ZOOM = 8.4;
/** A press that travels further than this is a pan that happened to start on a pin, not a tap. */
const TAP_SLOP = 6;
/** How long the map gets to draw itself before it is treated as stuck. */
const LOAD_TIMEOUT = 12000;
/** How long to wait for the browser to hand back a dropped drawing context. */
const CONTEXT_RESTORE_WAIT = 2500;

export interface MapHandle {
  zoomIn(): void;
  zoomOut(): void;
}

interface MapCanvasProps {
  ref: Ref<MapHandle>;
  /** The battles to pin: those that pass the current filter. */
  battles: Battle[];
  selected: Battle | null;
  /** Whether a sheet or panel is open over part of the map. */
  covered: boolean;
  /** Changes whenever the map should move to show all of `battles` again. */
  frameKey: string;
  /** Keep Albania in view when framing, rather than fitting the battles alone. */
  anchorHome: boolean;
  onSelect: (slug: string | null) => void;
  onReady: () => void;
}

/** The part of the map left visible once a sheet or panel is open, as camera padding. */
function visibleArea(map: MapLibreMap, covered: boolean): { top: number; bottom: number; left: number; right: number } {
  const { clientWidth, clientHeight } = map.getContainer();
  if (isDesktop()) {
    return { top: 88, bottom: 48, left: 48, right: covered ? Math.min(PANEL_SPACE, clientWidth / 2) + 32 : 48 };
  }
  return { top: 32, left: 32, right: 32, bottom: covered ? Math.round(clientHeight * PEEK_FRACTION) + 24 : 32 };
}

function boundsOf(battles: Battle[], anchorHome: boolean): LngLatBoundsLike {
  const [[west, south], [east, north]] = HOME_BOUNDS as [[number, number], [number, number]];
  const lngs = battles.map((battle) => battle.lng);
  const lats = battles.map((battle) => battle.lat);
  if (anchorHome || battles.length === 0) {
    lngs.push(west, east);
    lats.push(south, north);
  }
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/** Battles that share the exact same spot, earliest first. They get one pin between them. */
function groupBySpot(battles: Battle[]): Battle[][] {
  const spots = new Map<string, Battle[]>();
  for (const battle of battles) {
    const key = `${battle.lng},${battle.lat}`;
    const group = spots.get(key);
    if (group) group.push(battle);
    else spots.set(key, [battle]);
  }
  return [...spots.values()].map((group) => group.toSorted((a, b) => a.year - b.year));
}

/** Calls `callback` on a click or key press, but not for a pan that happened to start on the element. */
function onTap(element: HTMLElement, callback: () => void) {
  let pressedAt: [number, number] | null = null;
  element.addEventListener("pointerdown", (event) => {
    pressedAt = [event.clientX, event.clientY];
  });
  element.addEventListener("click", (event) => {
    // Otherwise the map would also see a click on empty ground and close the card again.
    event.stopPropagation();
    const travelled = pressedAt ? Math.hypot(event.clientX - pressedAt[0], event.clientY - pressedAt[1]) : 0;
    // `detail` is 0 for a keyboard press, which has no position to compare.
    if (event.detail === 0 || travelled <= TAP_SLOP) callback();
  });
}

/** One pin for several battles at the same spot: it shows how many, and opens a list to choose from. */
function createGroupPin(
  battles: Battle[],
  choose: (slug: string) => void,
  reveal: (menu: HTMLElement) => void
): HTMLDivElement {
  const place = placeOf(battles[0].location);
  const group = document.createElement("div");
  group.className = styles.group;

  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = styles.pin;
  pin.setAttribute("aria-label", `${battles.length} battles here`);
  pin.setAttribute("aria-expanded", "false");

  const dot = document.createElement("span");
  dot.className = `${styles.dot} ${styles.dotCount}`;
  dot.textContent = String(battles.length);

  const label = document.createElement("span");
  label.className = styles.pinLabel;
  label.textContent = place || `${battles.length} battles`;

  pin.append(dot, label);

  const menu = document.createElement("div");
  menu.className = styles.menu;

  const setOpen = (open: boolean) => {
    group.classList.toggle(styles.groupOpen, open);
    pin.setAttribute("aria-expanded", String(open));
  };

  for (const battle of battles) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = styles.menuItem;
    item.dataset.slug = battle.slug;

    const name = document.createElement("span");
    name.textContent = battle.name;
    item.append(name);

    const year = yearLabel(battle.year);
    if (year) {
      const when = document.createElement("span");
      when.className = styles.menuYear;
      when.textContent = year;
      item.append(when);
    }

    onTap(item, () => {
      setOpen(false);
      choose(battle.slug);
    });
    menu.append(item);
  }

  onTap(pin, () => {
    const open = !group.classList.contains(styles.groupOpen);
    setOpen(open);
    if (open) reveal(menu);
  });
  group.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !group.classList.contains(styles.groupOpen)) return;
    event.stopPropagation();
    setOpen(false);
    pin.focus();
  });

  group.append(pin, menu);
  return group;
}

/** Closes a group pin's list, if it has one open. */
function closeGroup(element: HTMLElement) {
  if (!element.classList.contains(styles.groupOpen)) return;
  element.classList.remove(styles.groupOpen);
  element.querySelector("button")?.setAttribute("aria-expanded", "false");
}

function createPin(battle: Battle): HTMLButtonElement {
  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = styles.pin;
  pin.setAttribute("aria-label", [battle.name, battle.date].filter(Boolean).join(", "));
  pin.setAttribute("aria-pressed", "false");

  const dot = document.createElement("span");
  dot.className = styles.dot;

  const label = document.createElement("span");
  label.className = styles.pinLabel;
  label.textContent = placeOf(battle.location) || battle.name;

  pin.append(dot, label);
  return pin;
}

export default function MapCanvas({
  ref,
  battles,
  selected,
  covered,
  frameKey,
  anchorHome,
  onSelect,
  onReady,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** One pin per spot, keyed by the slugs of the battles it stands for. */
  const pins = useRef(new Map<string, { marker: Marker; element: HTMLElement; slugs: string[] }>());
  const framedOnce = useRef(false);
  const [engine, setEngine] = useState<{ lib: MapLibre; map: MapLibreMap } | null>(null);
  /** Bumped to throw the map away and build a fresh one. */
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "slow" | "failed">("loading");

  const select = useEffectEvent(onSelect);
  const ready = useEffectEvent(onReady);

  /** Moves the map just enough that a group pin's open list is not cut off at an edge. */
  const revealMenu = useEffectEvent((menu: HTMLElement) => {
    const map = engine?.map;
    if (!map) return;
    const box = menu.getBoundingClientRect();
    const frame = map.getContainer().getBoundingClientRect();
    const area = visibleArea(map, covered);
    const top = frame.top + area.top - box.top;
    const bottom = box.bottom - (frame.bottom - area.bottom);
    const left = frame.left + area.left - box.left;
    const right = box.right - (frame.right - area.right);
    const dx = left > 0 ? -left : right > 0 ? right : 0;
    const dy = top > 0 ? -top : bottom > 0 ? bottom : 0;
    if (dx || dy) map.panBy([dx, dy], { duration: 300 });
  });

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => engine?.map.zoomIn(),
      zoomOut: () => engine?.map.zoomOut(),
    }),
    [engine]
  );

  function rebuild() {
    setEngine(null);
    setStatus("loading");
    setAttempt((count) => count + 1);
  }

  // Create the map, and again whenever it has to be rebuilt.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const registry = pins.current;
    const cleanups: (() => void)[] = [];
    let cancelled = false;
    framedOnce.current = false;

    const later = (callback: () => void, ms: number) => {
      const timer = window.setTimeout(callback, ms);
      cleanups.push(() => window.clearTimeout(timer));
      return timer;
    };

    loadMapLibre()
      .then((lib) => {
        if (cancelled) return;

        const map = new lib.Map({
          container,
          style: MAP_STYLE,
          bounds: HOME_BOUNDS,
          maxBounds: MAX_BOUNDS,
          minZoom: 4.5,
          maxZoom: 13,
          // North stays up and the map stays flat: one less thing to get lost in on a phone.
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          attributionControl: false,
        });
        cleanups.push(() => map.remove());
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();

        for (const place of MAP_LABELS) {
          const element = document.createElement("div");
          element.className = `${styles.label} ${styles[place.kind]}`;
          element.textContent = place.name;
          // Decorative: stops MapLibre announcing each one as a "Map marker" button.
          element.setAttribute("aria-hidden", "true");
          element.setAttribute("aria-label", "");
          element.setAttribute("role", "presentation");
          new lib.Marker({ element }).setLngLat([place.lng, place.lat]).addTo(map);
        }

        // The credit sits in whichever bottom corner the layout leaves free.
        const attribution = new lib.AttributionControl({ compact: true });
        const desktop = window.matchMedia(DESKTOP_QUERY);
        const placeAttribution = () => {
          if (map.hasControl(attribution)) map.removeControl(attribution);
          map.addControl(attribution, desktop.matches ? "bottom-right" : "bottom-left");
        };
        placeAttribution();
        desktop.addEventListener("change", placeAttribution);
        cleanups.push(() => desktop.removeEventListener("change", placeAttribution));

        // The country and sea names step back once town names take over.
        const syncZoom = () => container.toggleAttribute("data-close", map.getZoom() > 8.8);
        map.on("zoom", syncZoom);
        syncZoom();

        map.on("click", () => {
          for (const { element } of registry.values()) closeGroup(element);
          select(null);
        });

        // A tile that fails is just a gap; log it so a broken map can be explained.
        map.on("error", (event) => console.warn("[map]", event.error?.message ?? event));

        // If the map hasn't finished drawing after a while, its worker or tile requests have
        // likely stalled, which leaves an empty map with no error. Build a fresh one once;
        // after that, keep waiting but offer a retry, as it may just be a slow connection.
        // The first tile to arrive proves the worker and tile servers are answering. ("load" is
        // no good here: it waits for every last tile, and one slow relief tile holds it back.)
        let drawing = false;
        const onTile = (event: { tile?: unknown }) => {
          if (!event.tile) return;
          drawing = true;
          setStatus("ready");
          map.off("sourcedata", onTile);
        };
        map.on("sourcedata", onTile);
        // A page in a background tab draws nothing at all, so only time spent in view counts.
        const watch = () =>
          later(() => {
            if (drawing || cancelled) return;
            if (document.hidden) return watch();
            console.warn("[map] Still not drawn after", LOAD_TIMEOUT, "ms; attempt", attempt + 1);
            if (attempt === 0) rebuild();
            else setStatus("slow");
          }, LOAD_TIMEOUT);
        watch();

        // Phones drop the map's drawing context when the tab is put away, and don't always give
        // it back, which leaves a blank canvas. If it isn't restored quickly, start over.
        let lostTimer = 0;
        map.on("webglcontextlost", () => {
          window.clearTimeout(lostTimer);
          lostTimer = later(() => !cancelled && rebuild(), CONTEXT_RESTORE_WAIT);
        });
        map.on("webglcontextrestored", () => window.clearTimeout(lostTimer));

        // Coming back to the page (the back button, or switching apps) can leave a stale canvas.
        const refresh = () => {
          if (document.visibilityState !== "visible") return;
          map.resize();
          map.triggerRepaint();
        };
        window.addEventListener("pageshow", refresh);
        document.addEventListener("visibilitychange", refresh);
        cleanups.push(() => {
          window.removeEventListener("pageshow", refresh);
          document.removeEventListener("visibilitychange", refresh);
        });

        setEngine({ lib, map });
        // Only on arrival: a rebuilt map keeps whatever the reader has open.
        if (attempt === 0) ready();
      })
      .catch((error) => {
        console.error("[map] The map could not be created:", error);
        if (cancelled) return;
        // Usually a dropped download. Try once more before giving up.
        if (attempt === 0) later(rebuild, 1500);
        else setStatus("failed");
      });

    return () => {
      cancelled = true;
      registry.clear();
      for (const cleanup of cleanups) cleanup();
    };
  }, [attempt]);

  // Keep one pin per spot with a visible battle. Battles at the same spot share a numbered pin.
  useEffect(() => {
    if (!engine) return;
    const { lib, map } = engine;
    const registry = pins.current;
    const groups = groupBySpot(battles);
    const wanted = new Set(groups.map((group) => group.map((battle) => battle.slug).join("|")));

    for (const [key, pin] of registry) {
      if (wanted.has(key)) continue;
      pin.marker.remove();
      registry.delete(key);
    }

    for (const group of groups) {
      const slugs = group.map((battle) => battle.slug);
      const key = slugs.join("|");
      if (registry.has(key)) continue;

      let element: HTMLElement;
      if (group.length === 1) {
        element = createPin(group[0]);
        onTap(element, () => select(group[0].slug));
      } else {
        element = createGroupPin(group, (slug) => select(slug), (menu) => revealMenu(menu));
      }

      const marker = new lib.Marker({ element }).setLngLat([group[0].lng, group[0].lat]).addTo(map);
      registry.set(key, { marker, element, slugs });
    }
  }, [engine, battles]);

  // Highlight the selected pin and bring it into the part of the map the card leaves visible.
  useEffect(() => {
    if (!engine) return;
    const { map } = engine;

    for (const { element, slugs } of pins.current.values()) {
      const active = selected ? slugs.includes(selected.slug) : false;
      element.classList.toggle(styles.pinSelected, active);
      if (slugs.length === 1) {
        element.setAttribute("aria-pressed", String(active));
        continue;
      }
      closeGroup(element);
      for (const item of element.querySelectorAll<HTMLElement>("[data-slug]")) {
        item.setAttribute("aria-current", String(item.dataset.slug === selected?.slug));
      }
    }
    if (!selected) return;

    const area = visibleArea(map, true);
    map.flyTo({
      center: [selected.lng, selected.lat],
      zoom: Math.max(map.getZoom(), FOCUS_ZOOM),
      offset: [(area.left - area.right) / 2, (area.top - area.bottom) / 2],
      speed: 1.3,
      curve: 1.25,
      maxDuration: 1800,
    });
  }, [engine, selected]);

  const frame = useEffectEvent((map: MapLibreMap, animate: boolean) => {
    // A reader looking at a battle keeps their view.
    if (selected) return;
    map.fitBounds(boundsOf(battles, anchorHome), {
      padding: visibleArea(map, covered),
      maxZoom: FRAME_MAX_ZOOM,
      animate,
      duration: 900,
    });
  });

  // Show every visible battle: on arrival, and whenever the filter changes or the view is reset.
  useEffect(() => {
    if (!engine) return;
    frame(engine.map, framedOnce.current);
    framedOnce.current = true;
  }, [engine, frameKey]);

  return (
    <div className={styles.root}>
      <div key={attempt} ref={containerRef} className={styles.map} />
      {status === "loading" && (
        <p className={styles.loading} role="status">
          <span className={styles.spinner} aria-hidden="true" />
          Loading map…
        </p>
      )}
      {(status === "slow" || status === "failed") && (
        <div className={styles.unavailable} role="status">
          <p>
            {status === "slow"
              ? "The map is taking longer than usual to load."
              : "The map could not be shown on this device."}{" "}
            You can still browse with Explore Battles.
          </p>
          <button type="button" className={styles.retry} onClick={rebuild}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
