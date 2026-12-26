import { useEffect, useState } from "react";
import type { PiDesktopApi } from "../../../contracts/ipc";
import type { SessionSearchHit } from "../../../contracts/session-search";

/** Threads whose title or messages hold the query, searched in main once typing pauses. */
export function useSessionSearch(api: PiDesktopApi, query: string): readonly SessionSearchHit[] {
  const [hits, setHits] = useState<readonly SessionSearchHit[]>([]);
  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length < 2) {
      setHits([]);
      return undefined;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      void api
        .searchSessions(trimmed)
        .then((found) => {
          if (current) setHits(found);
        })
        .catch((error: unknown) => {
          console.error("[renderer] searchSessions failed", error);
          if (current) setHits([]);
        });
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [api, trimmed]);
  return hits;
}
