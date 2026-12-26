/**
 * Marks a person puts on a thread to find their way among many (issue #86): "unread" until they
 * open it again, and "hidden" for a while or until the agent answers. Kept in ui-state.json, so
 * they survive a restart.
 */
export const THREAD_HIDE_DURATIONS = ["1h", "1d", "1w", "reply"] as const;
export type ThreadHideDuration = (typeof THREAD_HIDE_DURATIONS)[number];

export interface ThreadMark {
  /** Marked unread by the person; cleared when they open the thread. */
  readonly unreadAt?: string;
  /** When the thread was hidden. */
  readonly hiddenAt?: string;
  /** Hidden until this time. */
  readonly hiddenUntil?: string;
  /** Hidden until the thread changes after `hiddenAt` (the agent answers). */
  readonly hiddenUntilReply?: boolean;
}

/** What a person can change on a thread's marks. */
export type ThreadMarkChange =
  { readonly unread: boolean } | { readonly hide: ThreadHideDuration | null };

const HOUR = 3_600_000;
const DURATION_MS: Record<Exclude<ThreadHideDuration, "reply">, number> = {
  "1h": HOUR,
  "1d": 24 * HOUR,
  "1w": 7 * 24 * HOUR,
};

export function isThreadMarkChange(value: unknown): value is ThreadMarkChange {
  if (typeof value !== "object" || value === null) return false;
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  const record = value as Record<string, unknown>;
  if (keys[0] === "unread") return typeof record.unread === "boolean";
  if (keys[0] === "hide") {
    return (
      record.hide === null || (THREAD_HIDE_DURATIONS as readonly unknown[]).includes(record.hide)
    );
  }
  return false;
}

/** The marks after a change; undefined when nothing is left. */
export function applyThreadMarkChange(
  mark: ThreadMark | undefined,
  change: ThreadMarkChange,
  now: Date,
): ThreadMark | undefined {
  const next: { -readonly [K in keyof ThreadMark]: ThreadMark[K] } = { ...mark };
  if ("unread" in change) {
    if (change.unread) next.unreadAt = mark?.unreadAt ?? now.toISOString();
    else delete next.unreadAt;
  } else {
    delete next.hiddenAt;
    delete next.hiddenUntil;
    delete next.hiddenUntilReply;
    if (change.hide) {
      next.hiddenAt = now.toISOString();
      if (change.hide === "reply") next.hiddenUntilReply = true;
      else next.hiddenUntil = new Date(now.getTime() + DURATION_MS[change.hide]).toISOString();
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Whether a thread is hidden right now. */
export function isThreadHidden(
  session: { readonly mark?: ThreadMark; readonly updatedAt: string },
  now: Date,
): boolean {
  const mark = session.mark;
  if (!mark?.hiddenAt) return false;
  if (mark.hiddenUntil && Date.parse(mark.hiddenUntil) <= now.getTime()) return false;
  if (mark.hiddenUntilReply && session.updatedAt > mark.hiddenAt) return false;
  return true;
}

/** Whether a thread shows as unread: something new since it was opened, or marked so. */
export function isThreadUnread(session: {
  readonly mark?: ThreadMark;
  readonly hasUnseenUpdate: boolean;
}): boolean {
  return session.hasUnseenUpdate || Boolean(session.mark?.unreadAt);
}

/** The marks still worth keeping: an expired hide is dropped. */
export function liveThreadMark(
  mark: ThreadMark,
  updatedAt: string | undefined,
  now: Date,
): ThreadMark | undefined {
  if (!mark.hiddenAt || isThreadHidden({ mark, updatedAt: updatedAt ?? "" }, now)) return mark;
  return applyThreadMarkChange(mark, { hide: null }, now);
}

export function isThreadMark(value: unknown): value is ThreadMark {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const allowed = new Set(["unreadAt", "hiddenAt", "hiddenUntil", "hiddenUntilReply"]);
  return (
    Object.keys(record).every((key) => allowed.has(key)) &&
    ["unreadAt", "hiddenAt", "hiddenUntil"].every(
      (key) => record[key] === undefined || typeof record[key] === "string",
    ) &&
    (record.hiddenUntilReply === undefined || record.hiddenUntilReply === true)
  );
}
