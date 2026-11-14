import { useEffect, useState } from "react";
import { getNow, type Clock } from "../server/clock.mjs";

export function useNow(clock: Clock = getNow) {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(clock()), 60_000);
    return () => clearInterval(timer);
  }, [clock]);
  return now;
}
