import type { MissionDefinition, MissionInput } from "../../../contracts/missions";
import { hostTimeZone, type Weekday } from "../../../contracts/scheduled-tasks";

export type MissionTriggerChoice = "manual" | "daily" | "weekly" | "interval" | "folder";

export interface MissionForm {
  readonly title: string;
  readonly workspaceId: string;
  readonly trigger: MissionTriggerChoice;
  /** HH:MM, for daily and weekly. */
  readonly time: string;
  readonly days: readonly Weekday[];
  readonly everyMinutes: string;
  readonly folder: string;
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
      trigger.kind === "folder"
        ? "folder"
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
    steps: mission.steps.map((step) => ({
      assistantId: step.assistantId ?? "",
      instruction: step.instruction,
    })),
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
    steps: form.steps.map((step) => ({
      ...(step.assistantId ? { assistantId: step.assistantId } : {}),
      instruction: step.instruction,
    })),
    ...(deliverable ? { deliverable } : {}),
    rules: form.rules
      .split("\n")
      .map((rule) => rule.trim())
      .filter(Boolean),
  };
}
