import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENGAGEMENT_EVENTS, VISIBLE_MS, watchEngagement } from "@/components/SiteAnalytics/engagement";

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";

  set(state: DocumentVisibilityState) {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

function setup(visibility: DocumentVisibilityState = "visible") {
  const target = new EventTarget();
  const doc = new FakeDocument();
  doc.visibilityState = visibility;
  const onEngaged = vi.fn();
  const stop = watchEngagement({ target, doc, onEngaged, now: () => Date.now() });
  return { target, doc, onEngaged, stop };
}

describe("watchEngagement", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("confirms after 2 seconds on screen", () => {
    const { onEngaged } = setup();
    vi.advanceTimersByTime(VISIBLE_MS - 1);
    expect(onEngaged).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onEngaged).toHaveBeenCalledTimes(1);
  });

  it("doesn't confirm a page closed within 2 seconds with nothing done (a link scanner)", () => {
    const { doc, onEngaged } = setup();
    vi.advanceTimersByTime(900);
    doc.set("hidden");
    vi.advanceTimersByTime(60_000);
    expect(onEngaged).not.toHaveBeenCalled();
  });

  it("counts only time on screen, added up across tab switches", () => {
    const { doc, onEngaged } = setup("hidden");
    vi.advanceTimersByTime(10_000);
    expect(onEngaged).not.toHaveBeenCalled();

    doc.set("visible");
    vi.advanceTimersByTime(1_500);
    doc.set("hidden");
    vi.advanceTimersByTime(10_000);
    expect(onEngaged).not.toHaveBeenCalled();

    doc.set("visible");
    vi.advanceTimersByTime(499);
    expect(onEngaged).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onEngaged).toHaveBeenCalledTimes(1);
  });

  it.each(ENGAGEMENT_EVENTS)("confirms at once on %s", (type) => {
    const { target, onEngaged } = setup("hidden");
    target.dispatchEvent(new Event(type));
    expect(onEngaged).toHaveBeenCalledTimes(1);
  });

  it("confirms only once", () => {
    const { target, onEngaged } = setup();
    target.dispatchEvent(new Event("scroll"));
    target.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(VISIBLE_MS * 3);
    expect(onEngaged).toHaveBeenCalledTimes(1);
  });

  it("stops watching when the page changes", () => {
    const { target, onEngaged, stop } = setup();
    stop();
    target.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(VISIBLE_MS * 3);
    expect(onEngaged).not.toHaveBeenCalled();
  });
});
