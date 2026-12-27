import type { SessionUsageSnapshot } from "@jarvis/session-driver";

import type { ChildThreadLink, SessionExtensionUiStateRecord } from "./desktop-state";

/** Deepest level the bar walks, whatever the agency allows. */
export const MAX_SUBAGENT_DEPTH = 5;

/**
 * A question a sub-agent waits on. A yes/no or a single choice (an approval) is answered from
 * the parent's bar; text to type opens the sub-agent's thread.
 */
export interface SubagentQuestion {
  readonly requestId: string;
  readonly kind: "confirm" | "select" | "input" | "editor";
  readonly title: string;
  readonly message?: string;
  /** The choices of a single-choice question. */
  readonly options?: readonly string[];
}

/** One sub-agent of a thread, with what its session reports (issue #88). */
export interface SubagentRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly status: ChildThreadLink["status"];
  /** 1 for a direct child, 2 for a child's child. */
  readonly depth: number;
  /** The session's total, compaction and cache warming included; absent before pi reports it. */
  readonly costUsd?: number;
  readonly tokens?: number;
  /** Share of the latest prompt read from the provider's cache. */
  readonly cacheRate?: number;
  /** Billed through a subscription: the cost is not money spent. */
  readonly subscription: boolean;
  readonly questions: readonly SubagentQuestion[];
}

export interface SubagentSources {
  readonly childThreadLinks: readonly ChildThreadLink[];
  readonly sessionUsageBySession: Readonly<Record<string, SessionUsageSnapshot>>;
  readonly sessionExtensionUiBySession: Readonly<Record<string, SessionExtensionUiStateRecord>>;
}

/** Every sub-agent below a thread, depth first. */
export function subagentRowsOf(
  sources: SubagentSources,
  parent: { readonly workspaceId: string; readonly sessionId: string },
): readonly SubagentRow[] {
  const rows: SubagentRow[] = [];
  const seen = new Set<string>();
  const visit = (workspaceId: string, sessionId: string, depth: number) => {
    for (const link of sources.childThreadLinks) {
      if (link.parentWorkspaceId !== workspaceId || link.parentSessionId !== sessionId) continue;
      if (seen.has(link.id)) continue;
      seen.add(link.id);
      const key = `${link.childWorkspaceId}:${link.childSessionId}`;
      const usage = sources.sessionUsageBySession[key];
      const last = usage?.lastTurn;
      const prompt = last ? last.input + last.cacheRead + last.cacheWrite : 0;
      const totals = usage?.totals;
      rows.push({
        id: link.id,
        workspaceId: link.childWorkspaceId,
        sessionId: link.childSessionId,
        title: link.title,
        status: link.status,
        depth,
        ...(totals
          ? {
              costUsd: totals.cost,
              tokens: totals.input + totals.output + totals.cacheRead + totals.cacheWrite,
            }
          : {}),
        ...(last && prompt > 0 ? { cacheRate: last.cacheRead / prompt } : {}),
        subscription: usage?.subscription ?? false,
        questions: (sources.sessionExtensionUiBySession[key]?.pendingDialogs ?? []).map(
          (dialog) => ({
            requestId: dialog.requestId,
            kind: dialog.kind,
            title: dialog.title,
            ...("message" in dialog && dialog.message ? { message: dialog.message } : {}),
            ...(dialog.kind === "select" && !dialog.allowMultiple
              ? { options: dialog.options }
              : {}),
          }),
        ),
      });
      if (depth < MAX_SUBAGENT_DEPTH) visit(link.childWorkspaceId, link.childSessionId, depth + 1);
    }
  };
  visit(parent.workspaceId, parent.sessionId, 1);
  return rows;
}
