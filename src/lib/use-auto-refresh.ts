import { useEffect, useRef } from "react";

export function useAutoRefreshOnFocus(
  refresh: () => void,
  minIntervalMs = 15000,
) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    let lastRun = Date.now();
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastRun >= minIntervalMs
      ) {
        lastRun = Date.now();
        refreshRef.current();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [minIntervalMs]);
}
