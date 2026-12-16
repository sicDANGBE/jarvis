import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import type { TurnChangeSummary } from "../../../../contracts/review";
import type { TimelineTranscriptItem } from "../../../../contracts/timeline-types";
import { useActiveTheme } from "../../../ui/active-theme";
import { buildDisplayTimelineItems } from "../timeline-turns";
import { useThreadSearch } from "./use-thread-search";
import { useTimelineViewport } from "./use-timeline-viewport";

/** The rows of the selected thread, their viewport, and find in thread over them. */
export function useConversationTimeline({
  sessionKey,
  transcript,
  running,
  runningSince,
  turnChanges,
  active,
  transcriptReady,
  paneRef,
}: {
  readonly sessionKey: string;
  readonly transcript: readonly TimelineTranscriptItem[];
  readonly running: boolean;
  readonly runningSince: string | undefined;
  readonly turnChanges: readonly TurnChangeSummary[];
  readonly active: boolean;
  readonly transcriptReady: boolean;
  readonly paneRef: MutableRefObject<HTMLDivElement | null>;
}) {
  const { detail } = useActiveTheme().appearance;
  // Find in thread reads the rows on screen, so nothing stays folded while it is open.
  const [searching, setSearching] = useState(false);
  const groupTools = detail === "summary" && !searching;
  const rows = useMemo(
    () =>
      buildDisplayTimelineItems(transcript, {
        lastTurnRunning: running,
        runningSince: running ? runningSince : undefined,
        turnChanges,
        groupTools,
      }),
    [transcript, running, runningSince, turnChanges, groupTools],
  );
  const viewport = useTimelineViewport({ sessionKey, rows, active, transcriptReady, paneRef });
  const threadSearch = useThreadSearch(paneRef, viewport.navigateToElement, viewport.setSearchMode);
  useEffect(() => setSearching(threadSearch.isOpen), [threadSearch.isOpen]);
  return { viewport, threadSearch };
}
