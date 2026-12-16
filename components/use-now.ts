"use client";

import { useEffect, useState } from "react";

/** The current time, updated every minute so SLA countdowns stay current without reloading the workspace. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
