import { useEffect, useRef, useState } from "react";
import type { TimelineTranscriptItem } from "../../../contracts/timeline-types";
import { useTranslation } from "../../i18n";

const MAX_SPOKEN = 600;

/** The reply as a screen reader should say it: no Markdown marks, code blocks named, kept short. */
export function spokenText(markdown: string): string {
  const text = markdown
    .replace(/```[\s\S]*?(```|$)/g, " (code) ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>|~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > MAX_SPOKEN ? `${text.slice(0, MAX_SPOKEN).trimEnd()}…` : text;
}

function lastAssistantMessage(
  transcript: readonly TimelineTranscriptItem[],
): { readonly id: string; readonly text: string } | undefined {
  for (let index = transcript.length - 1; index >= 0; index -= 1) {
    const item = transcript[index];
    if (item?.kind === "message" && item.role === "assistant" && item.text.trim()) {
      return { id: item.id, text: item.text };
    }
  }
  return undefined;
}

/**
 * Tells screen readers when Jarvis starts working and what it answered (issue #85). The streamed
 * reply is not read token by token: one polite announcement at the start, one at the end.
 */
export function ConversationAnnouncer({
  transcript,
  running,
}: {
  readonly transcript: readonly TimelineTranscriptItem[];
  readonly running: boolean;
}) {
  const { t } = useTranslation();
  const [announcement, setAnnouncement] = useState("");
  const wasRunning = useRef(running);
  const latest = lastAssistantMessage(transcript);
  const latestRef = useRef(latest);
  latestRef.current = latest;
  const startedAfter = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (running && !wasRunning.current) {
      startedAfter.current = latestRef.current?.id;
      setAnnouncement(t("conversation.a11y.working"));
    } else if (!running && wasRunning.current) {
      const reply = latestRef.current;
      setAnnouncement(
        reply && reply.id !== startedAfter.current
          ? t("conversation.a11y.answered", { text: spokenText(reply.text) })
          : t("conversation.a11y.finished"),
      );
    }
    wasRunning.current = running;
  }, [running, t]);

  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="sr-only"
      data-testid="conversation-announcer"
      role="status"
    >
      {announcement}
    </div>
  );
}
