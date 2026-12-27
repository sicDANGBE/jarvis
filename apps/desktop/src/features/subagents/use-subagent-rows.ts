import { useMemo } from "react";

import type { DesktopAppState } from "../../../contracts/desktop-state";
import { subagentRowsOf, type SubagentRow } from "../../../contracts/subagents";

const NONE: readonly SubagentRow[] = [];

/** The selected thread's sub-agents (issue #88), from what the window already holds. */
export function useSubagentRows(
  snapshot: DesktopAppState | null,
  workspaceId: string | undefined,
  sessionId: string | undefined,
): readonly SubagentRow[] {
  const links = snapshot?.childThreadLinks;
  const usage = snapshot?.sessionUsageBySession;
  const ui = snapshot?.sessionExtensionUiBySession;
  return useMemo(
    () =>
      links && usage && ui && workspaceId && sessionId
        ? subagentRowsOf(
            {
              childThreadLinks: links,
              sessionUsageBySession: usage,
              sessionExtensionUiBySession: ui,
            },
            { workspaceId, sessionId },
          )
        : NONE,
    [links, usage, ui, workspaceId, sessionId],
  );
}
