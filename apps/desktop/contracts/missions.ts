import { parseCron } from "./cron";
import type { ScheduledTaskSchedule } from "./scheduled-tasks";

/**
 * Missions (A4, issue #95): regular work handed to one or more assistants. Each run is its own
 * thread; the user reacts to its report. Everything stays on this computer.
 */

export const MAX_MISSION_STEPS = 5;
export const MAX_MISSION_RULES = 20;
export const MAX_MISSION_RUNS = 100;
export const MAX_MISSION_TEXT = 4000;

export const MIN_MCP_POLL_MINUTES = 1;
export const MAX_MCP_POLL_MINUTES = 1440;
export const MAX_MISSION_SCRIPT = 8000;

export type MissionTrigger =
  | { readonly kind: "manual" }
  | { readonly kind: "schedule"; readonly schedule: ScheduledTaskSchedule }
  | { readonly kind: "folder"; readonly path: string }
  /** Five-field cron expression, in the computer's time zone (issue #84). */
  | { readonly kind: "cron"; readonly expression: string }
  /**
   * An event of an MCP server (issue #84): Jarvis calls the tool every few minutes and starts a
   * run when its answer changes (a new mail, a new ticket). The first answer is the baseline.
   */
  | {
      readonly kind: "mcp";
      readonly server: string;
      readonly tool: string;
      readonly arguments?: Readonly<Record<string, unknown>>;
      readonly everyMinutes: number;
    };

/**
 * What a run does (issue #84): hand the steps to the agent (default), run a script in the
 * sandbox, or run a command on the computer. The user approves the full text when saving.
 */
export type MissionAction =
  | { readonly kind: "prompt" }
  | { readonly kind: "script"; readonly script: string }
  | { readonly kind: "command"; readonly command: string };

export interface MissionStep {
  /** Empty: Jarvis itself. Only the first step may leave it empty. */
  readonly assistantId?: string;
  readonly instruction: string;
}

export interface MissionInput {
  readonly title: string;
  readonly workspaceId: string;
  readonly trigger: MissionTrigger;
  /** Absent: the steps go to the agent. */
  readonly action?: MissionAction;
  /** Empty for a script or a command. */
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
  /** Command action: digests of the scripts it named when the user approved it (D28). */
  readonly pins?: Readonly<Record<string, string>>;
  /** MCP trigger: a digest of the tool's last answer. */
  readonly lastEventDigest?: string;
  /** MCP trigger: when the tool was last called, and why it failed. */
  readonly lastPollAt?: string;
  readonly lastPollError?: string;
}

export type MissionReactionKind = "validate" | "correct" | "redo" | "never";

export interface MissionReaction {
  readonly kind: MissionReactionKind;
  readonly note?: string;
  readonly at: string;
}

export type MissionRunCause = "schedule" | "folder" | "manual" | "redo" | "cron" | "mcp";

export interface MissionRun {
  readonly id: string;
  readonly missionId: string;
  readonly workspaceId: string;
  readonly sessionId?: string;
  readonly cause: MissionRunCause;
  /** The new file that started a folder run. */
  readonly file?: string;
  /** The MCP tool's new answer that started an event run, shortened. */
  readonly event?: string;
  /** Exit code of a script or command run. */
  readonly exitCode?: number;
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
  const action = parseAction(record.action);
  const rawSteps = record.steps ?? [];
  if (!Array.isArray(rawSteps)) throw new MissionError("steps must be a list");
  if (action.kind === "prompt" && rawSteps.length === 0) {
    throw new MissionError("a mission needs at least one step");
  }
  if (action.kind !== "prompt" && rawSteps.length > 0) {
    throw new MissionError("a script or a command has no steps");
  }
  if (rawSteps.length > MAX_MISSION_STEPS) {
    throw new MissionError(`at most ${MAX_MISSION_STEPS} steps`);
  }
  const steps = rawSteps.map((entry, index): MissionStep => {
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
  return {
    title,
    workspaceId,
    trigger,
    ...(action.kind === "prompt" ? {} : { action }),
    steps,
    ...(deliverable ? { deliverable } : {}),
    rules,
  };
}

function parseAction(raw: unknown): MissionAction {
  if (raw === undefined || raw === null) return { kind: "prompt" };
  if (typeof raw !== "object") throw new MissionError("action is invalid");
  const record = raw as Record<string, unknown>;
  if (record.kind === "prompt") return { kind: "prompt" };
  if (record.kind === "script" || record.kind === "command") {
    const body = record.kind === "script" ? record.script : record.command;
    if (typeof body !== "string" || !body.trim()) {
      throw new MissionError(`${record.kind} is required`);
    }
    if (body.length > MAX_MISSION_SCRIPT) throw new MissionError(`${record.kind} is too long`);
    if (body.includes("\0")) throw new MissionError(`${record.kind} is invalid`);
    return record.kind === "script"
      ? { kind: "script", script: body.trim() }
      : { kind: "command", command: body.trim() };
  }
  throw new MissionError("action must be prompt, script or command");
}

const MCP_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

/** The full text the user approves for a mission (issue #84): trigger, then action. */
export function missionApprovalText(input: MissionInput): string {
  const lines: string[] = [];
  const trigger = input.trigger;
  if (trigger.kind === "cron") lines.push(`cron : ${trigger.expression}`);
  else if (trigger.kind === "folder") lines.push(`dossier : ${trigger.path}`);
  else if (trigger.kind === "mcp") {
    lines.push(
      `MCP : ${trigger.server} › ${trigger.tool} ${JSON.stringify(trigger.arguments ?? {})} (${trigger.everyMinutes} min)`,
    );
  } else if (trigger.kind === "schedule")
    lines.push(`horaire : ${JSON.stringify(trigger.schedule)}`);
  else lines.push("à la main");
  const action = input.action ?? { kind: "prompt" };
  if (action.kind === "script") lines.push("", "Script (bac à sable) :", action.script);
  else if (action.kind === "command") lines.push("", "Commande (sur le poste) :", action.command);
  else {
    input.steps.forEach((step, index) => {
      lines.push(
        "",
        `Étape ${index + 1}${step.assistantId ? ` (@${step.assistantId})` : ""} :`,
        step.instruction,
      );
    });
    if (input.deliverable) lines.push("", `Livrable : ${input.deliverable}`);
  }
  return lines.join("\n");
}

/** Whether the trigger, the action or the steps differ: what the user approved changed. */
export function missionNeedsApproval(
  previous: MissionInput | undefined,
  next: MissionInput,
): boolean {
  if (!previous) return true;
  return missionApprovalText(previous) !== missionApprovalText(next);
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
  if (record.kind === "cron") {
    const expression = text(record.expression, "cron", true)!;
    try {
      parseCron(expression);
    } catch (error) {
      throw new MissionError(error instanceof Error ? error.message : String(error));
    }
    return { kind: "cron", expression };
  }
  if (record.kind === "mcp") {
    const server = text(record.server, "MCP server", true)!;
    const tool = text(record.tool, "MCP tool", true)!;
    if (!MCP_NAME.test(server) || !MCP_NAME.test(tool)) {
      throw new MissionError("MCP server or tool name is invalid");
    }
    const everyMinutes = record.everyMinutes;
    if (
      typeof everyMinutes !== "number" ||
      !Number.isInteger(everyMinutes) ||
      everyMinutes < MIN_MCP_POLL_MINUTES ||
      everyMinutes > MAX_MCP_POLL_MINUTES
    ) {
      throw new MissionError("MCP interval is invalid");
    }
    const args = record.arguments;
    if (args !== undefined && (typeof args !== "object" || args === null || Array.isArray(args))) {
      throw new MissionError("MCP arguments must be an object");
    }
    if (args !== undefined && JSON.stringify(args).length > MAX_MISSION_TEXT) {
      throw new MissionError("MCP arguments are too long");
    }
    return {
      kind: "mcp",
      server,
      tool,
      ...(args && Object.keys(args).length > 0
        ? { arguments: args as Record<string, unknown> }
        : {}),
      everyMinutes,
    };
  }
  throw new MissionError("trigger must be manual, schedule, folder, cron or mcp");
}
