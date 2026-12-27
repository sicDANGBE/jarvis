import type { MissionDefinition, MissionInput } from "../../../contracts/missions";
import { hostTimeZone, type Weekday } from "../../../contracts/scheduled-tasks";

export type MissionTriggerChoice =
  "manual" | "daily" | "weekly" | "interval" | "cron" | "folder" | "mcp";

export type MissionActionChoice = "prompt" | "script" | "command";

export interface MissionForm {
  readonly title: string;
  readonly workspaceId: string;
  readonly trigger: MissionTriggerChoice;
  /** HH:MM, for daily and weekly. */
  readonly time: string;
  readonly days: readonly Weekday[];
  readonly everyMinutes: string;
  readonly folder: string;
  readonly cron: string;
  readonly mcpServer: string;
  readonly mcpTool: string;
  /** JSON object, may be empty. */
  readonly mcpArguments: string;
  readonly mcpEveryMinutes: string;
  readonly action: MissionActionChoice;
  /** The script or the command. */
  readonly actionText: string;
  readonly steps: readonly { readonly assistantId: string; readonly instruction: string }[];
  readonly deliverable: string;
  /** One rule per line. */
  readonly rules: string;
}

export function emptyMissionForm(workspaceId: string): MissionForm {
  return {
    title: "",
    workspaceId,
    trigger: "manual",
    time: "08:00",
    days: [1],
    everyMinutes: "60",
    folder: "",
    cron: "0 8 * * 1-5",
    mcpServer: "",
    mcpTool: "",
    mcpArguments: "",
    mcpEveryMinutes: "5",
    action: "prompt",
    actionText: "",
    steps: [{ assistantId: "", instruction: "" }],
    deliverable: "",
    rules: "",
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

export function missionToForm(mission: MissionDefinition): MissionForm {
  const base = emptyMissionForm(mission.workspaceId);
  const trigger = mission.trigger;
  const schedule = trigger.kind === "schedule" ? trigger.schedule : undefined;
  return {
    ...base,
    title: mission.title,
    trigger:
      trigger.kind === "folder" || trigger.kind === "cron" || trigger.kind === "mcp"
        ? trigger.kind
        : schedule?.kind === "daily" || schedule?.kind === "weekly" || schedule?.kind === "interval"
          ? schedule.kind
          : "manual",
    ...(schedule && (schedule.kind === "daily" || schedule.kind === "weekly")
      ? { time: `${pad(schedule.hour)}:${pad(schedule.minute)}` }
      : {}),
    ...(schedule?.kind === "weekly" ? { days: schedule.days } : {}),
    ...(schedule?.kind === "interval"
      ? { everyMinutes: String(Math.round(schedule.everyMs / 60_000)) }
      : {}),
    folder: trigger.kind === "folder" ? trigger.path : "",
    ...(trigger.kind === "cron" ? { cron: trigger.expression } : {}),
    ...(trigger.kind === "mcp"
      ? {
          mcpServer: trigger.server,
          mcpTool: trigger.tool,
          mcpArguments: trigger.arguments ? JSON.stringify(trigger.arguments) : "",
          mcpEveryMinutes: String(trigger.everyMinutes),
        }
      : {}),
    action: mission.action?.kind ?? "prompt",
    actionText:
      mission.action?.kind === "script"
        ? mission.action.script
        : mission.action?.kind === "command"
          ? mission.action.command
          : "",
    steps:
      mission.steps.length > 0
        ? mission.steps.map((step) => ({
            assistantId: step.assistantId ?? "",
            instruction: step.instruction,
          }))
        : base.steps,
    deliverable: mission.deliverable ?? "",
    rules: mission.rules.join("\n"),
  };
}

/** What the form sends; the main process validates it (`parseMissionInput`). */
export function formToMission(form: MissionForm): MissionInput {
  const [hour = 8, minute = 0] = form.time.split(":").map(Number);
  const timeZone = hostTimeZone();
  const trigger: MissionInput["trigger"] =
    form.trigger === "manual"
      ? { kind: "manual" }
      : form.trigger === "folder"
        ? { kind: "folder", path: form.folder.trim() }
        : form.trigger === "cron"
          ? { kind: "cron", expression: form.cron.trim() }
          : form.trigger === "mcp"
            ? {
                kind: "mcp",
                server: form.mcpServer.trim(),
                tool: form.mcpTool.trim(),
                ...(form.mcpArguments.trim()
                  ? { arguments: parseArguments(form.mcpArguments) }
                  : {}),
                everyMinutes: Number(form.mcpEveryMinutes),
              }
            : form.trigger === "interval"
              ? {
                  kind: "schedule",
                  schedule: { kind: "interval", everyMs: Number(form.everyMinutes) * 60_000 },
                }
              : form.trigger === "daily"
                ? { kind: "schedule", schedule: { kind: "daily", hour, minute, timeZone } }
                : {
                    kind: "schedule",
                    schedule: { kind: "weekly", days: form.days, hour, minute, timeZone },
                  };
  const deliverable = form.deliverable.trim();
  return {
    title: form.title.trim(),
    workspaceId: form.workspaceId,
    trigger,
    ...(form.action === "script"
      ? { action: { kind: "script" as const, script: form.actionText } }
      : form.action === "command"
        ? { action: { kind: "command" as const, command: form.actionText } }
        : {}),
    steps:
      form.action === "prompt"
        ? form.steps.map((step) => ({
            ...(step.assistantId ? { assistantId: step.assistantId } : {}),
            instruction: step.instruction,
          }))
        : [],
    ...(deliverable ? { deliverable } : {}),
    rules: form.rules
      .split("\n")
      .map((rule) => rule.trim())
      .filter(Boolean),
  };
}

export class MissionFormError extends Error {}

/** The MCP arguments, typed as a JSON object. */
function parseArguments(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new MissionFormError("mcpArguments");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new MissionFormError("mcpArguments");
  }
  return value as Record<string, unknown>;
}
