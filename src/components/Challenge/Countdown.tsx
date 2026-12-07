"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { formatWait } from "./time";

/**
 * The time left until `to`, kept up to date. Only shown once the page is in the browser, so the
 * server never renders a time that would already be wrong. Calls onDone once the time is up.
 */
export default function Countdown({ to, onDone }: { to: string; onDone?: () => void }) {
  const target = Date.parse(to);
  const [now, setNow] = useState(() => Date.now());
  const done = useEffectEvent(() => onDone?.());

  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time >= target) done();
    };
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, [target]);

  const left = target - now;
  return <time dateTime={to}>{left > 0 ? formatWait(left) : "a moment"}</time>;
}
