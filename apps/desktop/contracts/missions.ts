import type { ScheduledTaskSchedule } from "./scheduled-tasks";

/**
 * Missions (A4, issue #95): regular work handed to one or more assistants. Each run is its own
 * thread; the user reacts to its report. Everything stays on this computer.
 */

export const MAX_MISSION_STEPS = 5;
export const MAX_MISSION_RULES = 20;
export const MAX_MISSION_RUNS = 100;
export const MAX_MISSION_TEXT = 4000;

export type MissionTrigger =
  | { readonly kind: "manual" }
  | { readonly kind: "schedule"; readonly schedule: ScheduledTaskSchedule }
  | { readonly kind: "folder"; readonly path: string };

export interface MissionStep {
  /** Empty: Jarvis itself. Only the first step may leave it empty. */
  readonly assistantId?: string;
  readonly instruction: string;
}

export interface MissionInput {
  readonly title: string;
  readonly workspaceId: string;
  readonly trigger: MissionTrigger;
  readonly steps: readonly MissionStep[];
  readonly deliverable?: string;
  /** "Ne plus faire ceci": permanent rules, given to every run. */
  readonly rules: readonly string[];
}

export interface MissionDefinition extends MissionInput {
  readonly id: string;
  readonly status: "active" | "paused";
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly nextRunAt?: string;
}

export type MissionReactionKind = "validate" | "correct" | "redo" | "never";

export interface MissionReaction {
  readonly kind: MissionReactionKind;
  readonly note?: string;
  readonly at: string;
}

export type MissionRunCause = "schedule" | "folder" | "manual" | "redo";

export interface MissionRun {
  readonly id: string;
  readonly missionId: string;
  readonly workspaceId: string;
  readonly sessionId?: string;
  readonly cause: MissionRunCause;
  /** The new file that started a folder run. */
  readonly file?: string;
  /** The user's instruction for a run started by "Refaire". */
  readonly redoNote?: string;
  readonly firedAt: string;
  readonly finishedAt?: string;
  readonly status: "running" | "done" | "failed";
  /** Index of the step under way, or of the last one for a finished run. */
  readonly step: number;
  readonly error?: string;
  /** The last reply of the thread: the run's report. */
  readonly report?: string;
  readonly costUsd?: number;
  readonly tokens?: number;
  readonly reaction?: MissionReaction;
}

export interface MissionStats {
  readonly runs: number;
  readonly reacted: number;
  readonly validated: number;
  /** Share of validated runs among those with a reaction, 0..1; absent without reactions. */
  readonly validationRate?: number;
  readonly costUsd: number;
  readonly averageDurationMs?: number;
}

export interface MissionsState {
  readonly missions: readonly MissionDefinition[];
  readonly runs: readonly MissionRun[];
}

export interface MissionReactionInput {
  readonly runId: string;
  readonly kind: MissionReactionKind;
  readonly note?: string;
}

export function missionStats(runs: readonly MissionRun[]): MissionStats {
  const reacted = runs.filter((run) => run.reaction);
  const validated = reacted.filter((run) => run.reaction?.kind === "validate").length;
  const finished = runs.filter((run) => run.finishedAt);
  const durations = finished.map((run) => Date.parse(run.finishedAt!) - Date.parse(run.firedAt));
  return {
    runs: runs.length,
    reacted: reacted.length,
    validated,
    ...(reacted.length > 0 ? { validationRate: validated / reacted.length } : {}),
    costUsd: runs.reduce((sum, run) => sum + (run.costUsd ?? 0), 0),
    ...(durations.length > 0
      ? { averageDurationMs: durations.reduce((sum, value) => sum + value, 0) / durations.length }
      : {}),
  };
}

export class MissionError extends Error {}

function text(value: unknown, name: string, required: boolean): string | undefined {
  if (value === undefined || value === null || value === "") {
    if (required) throw new MissionError(`${name} is required`);
    return undefined;
  }
  if (typeof value !== "string") throw new MissionError(`${name} must be text`);
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw new MissionError(`${name} is required`);
    return undefined;
  }
  if (trimmed.length > MAX_MISSION_TEXT) throw new MissionError(`${name} is too long`);
  return trimmed;
}

const ASSISTANT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Validates a mission sent by the renderer; the schedule check is the scheduled tasks' one. */
export function parseMissionInput(
  raw: unknown,
  assertSchedule: (value: unknown) => ScheduledTaskSchedule,
): MissionInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new MissionError("mission must be an object");
  }
  const record = raw as Record<string, unknown>;
  const title = text(record.title, "title", true)!;
  if (title.length > 120) throw new MissionError("title is too long");
  const workspaceId = text(record.workspaceId, "workspaceId", true)!;
  const trigger = parseTrigger(record.trigger, assertSchedule);
  if (!Array.isArray(record.steps) || record.steps.length === 0) {
    throw new MissionError("a mission needs at least one step");
  }
  if (record.steps.length > MAX_MISSION_STEPS) {
    throw new MissionError(`at most ${MAX_MISSION_STEPS} steps`);
  }
  const steps = record.steps.map((entry, index): MissionStep => {
    if (!entry || typeof entry !== "object") throw new MissionError(`step ${index + 1} is invalid`);
    const step = entry as Record<string, unknown>;
    const assistantId = text(step.assistantId, `step ${index + 1} assistant`, false);
    if (assistantId && !ASSISTANT_ID.test(assistantId)) {
      throw new MissionError(`step ${index + 1} assistant is invalid`);
    }
    if (!assistantId && index > 0) {
      throw new MissionError(`step ${index + 1} needs an assistant`);
    }
    const instruction = text(step.instruction, `step ${index + 1} instruction`, true)!;
    return { ...(assistantId ? { assistantId } : {}), instruction };
  });
  const deliverable = text(record.deliverable, "deliverable", false);
  const rulesRaw = record.rules ?? [];
  if (!Array.isArray(rulesRaw)) throw new MissionError("rules must be a list");
  const rules = rulesRaw
    .map((rule, index) => text(rule, `rule ${index + 1}`, false))
    .filter((rule): rule is string => Boolean(rule));
  if (rules.length > MAX_MISSION_RULES)
    throw new MissionError(`at most ${MAX_MISSION_RULES} rules`);
  return { title, workspaceId, trigger, steps, ...(deliverable ? { deliverable } : {}), rules };
}

function parseTrigger(
  raw: unknown,
  assertSchedule: (value: unknown) => ScheduledTaskSchedule,
): MissionTrigger {
  if (!raw || typeof raw !== "object") throw new MissionError("trigger is required");
  const record = raw as Record<string, unknown>;
  if (record.kind === "manual") return { kind: "manual" };
  if (record.kind === "schedule") {
    try {
      const schedule = assertSchedule(record.schedule);
      if (schedule.kind === "once") throw new MissionError("a mission repeats");
      return { kind: "schedule", schedule };
    } catch (error) {
      throw error instanceof MissionError
        ? error
        : new MissionError(error instanceof Error ? error.message : String(error));
    }
  }
  if (record.kind === "folder") {
    const path = text(record.path, "folder", true)!;
    if (!path.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(path)) {
      throw new MissionError("folder must be an absolute path");
    }
    return { kind: "folder", path };
  }
  throw new MissionError("trigger must be manual, schedule or folder");
}
