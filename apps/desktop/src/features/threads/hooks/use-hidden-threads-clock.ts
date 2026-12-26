import { useEffect, useState } from "react";
import type { DesktopAppState } from "../../../../contracts/desktop-state";

/**
 * The time the thread list is built for. It moves on each minute while a thread is hidden until
 * a given time (issue #86), so the thread comes back without waiting for another change.
 */
export function useHiddenThreadsClock(state: DesktopAppState | null): number {
  const [now, setNow] = useState(() => Date.now());
  const timed =
    state?.workspaces.some((workspace) =>
      workspace.sessions.some((session) => session.mark?.hiddenUntil),
    ) ?? false;
  useEffect(() => {
    setNow(Date.now());
    if (!timed) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [timed, state?.revision]);
  return now;
}
