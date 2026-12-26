/**
 * Watches ("veilles"): what the agent follows on its own once its turn is over. A watch belongs to
 * one discussion, wakes the agent there when something happens, and always ends by itself.
 */
export const MIN_WATCH_INTERVAL_MS = 60_000;
export const DEFAULT_WATCH_HOURS = 4;
/** Longest time the agent keeps waking itself after the user's last word, renewals included. */
export const MAX_WATCH_HOURS = 24;
/** Most wakes over the same period, all the watches of the discussion together. */
export const MAX_WATCH_WAKES = 100;
export const MAX_SESSION_WATCHES = 5;
export const MAX_WATCH_TEXT = 4000;
/** Times the repair approved in advance may run during one watch. */
export const MAX_WATCH_REPAIRS = 10;
/** The user reads the whole command before approving it. */
export const MAX_REPAIR_COMMAND = 1000;

export interface WatchFile {
  /** Absolute path; the file may not exist yet. */
  readonly path: string;
  /** Wakes the agent when one of these texts is added to the file (any case). */
  readonly contains?: readonly string[];
  /** Wakes the agent when the file or folder appears, changes or disappears. */
  readonly onChange?: boolean;
  /** Wakes the agent when nothing changed for this long: the job may be stuck. */
  readonly quietMs?: number;
}

export interface WatchInput {
  readonly title: string;
  /** What the agent does at each wake. */
  readonly instruction: string;
  readonly everyMs?: number;
  readonly file?: WatchFile;
  /** Wakes the agent when this process ends. */
  readonly pid?: number;
  readonly durationMs: number;
}

/** The one command the user approved in advance for a watch. */
export interface WatchRepair {
  readonly command: string;
  readonly outsideSandbox: boolean;
  readonly usesLeft: number;
}

/** What the discussion shows of a watch. */
export interface WatchSummary {
  readonly id: string;
  readonly title: string;
  readonly sessionId: string;
  readonly expiresAt: string;
  readonly wakes: number;
  readonly lastWakeAt?: string;
  readonly repair?: WatchRepair;
}

export class WatchError extends Error {}
