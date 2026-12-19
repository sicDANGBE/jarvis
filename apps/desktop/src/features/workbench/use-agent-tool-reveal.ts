import { useEffect, useRef } from "react";

import type { PiDesktopApi } from "../../../contracts/ipc";

/**
 * What the agent does shows in the side panel: its browser actions (issue #28), the diagrams
 * (#29) and the documents (#81) it opens bring their tab forward.
 */
export function useAgentToolReveal(
  api: PiDesktopApi | undefined,
  open: (kind: "browser" | "drawio" | "office") => void,
): void {
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const offs = [
      api?.onBrowserActivity?.(() => openRef.current("browser")),
      api?.onDrawioReveal?.(() => openRef.current("drawio")),
      api?.onOfficeEditorReveal?.(() => openRef.current("office")),
    ];
    return () => {
      for (const off of offs) off?.();
    };
  }, [api]);
}
