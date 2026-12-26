/** The agent's tools for watches (`watches.ts`): start_watch, list_watches, stop_watch. */
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import type {
  ExtensionContext,
  ExtensionFactory,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";

import {
  DEFAULT_WATCH_HOURS,
  MAX_WATCH_HOURS,
  MAX_WATCH_REPAIRS,
  MAX_WATCH_TEXT,
  MIN_WATCH_INTERVAL_MS,
  WatchError,
  type WatchFile,
  type WatchInput,
} from "../../contracts/watches";
import { mainT } from "../i18n/main-messages";
import { repairRequest, type PreparedRepair } from "./watch-repairs";
import { WATCH_MESSAGE_PREFIX, type WatchService, type WatchThreadRef } from "./watches";

export interface WatchesExtensionDeps {
  readonly service: () => WatchService;
  readonly threadRef: (ctx: ExtensionContext) => WatchThreadRef;
  /** The repair the user approved for this very call, if any. */
  readonly approvedRepair: (toolCallId: string) => PreparedRepair | undefined;
}

type WatchTool = ToolDefinition<any, Record<string, unknown>>;

const MINUTE_MS = 60_000;

function text(value: unknown, name: string, max = MAX_WATCH_TEXT): string {
  if (typeof value !== "string" || !value.trim()) throw new WatchError(`${name} is required.`);
  if (value.length > max) throw new WatchError(`${name} is too long.`);
  return value.trim();
}

function minutes(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  const ms = typeof value === "number" ? Math.round(value * MINUTE_MS) : Number.NaN;
  if (!(ms >= MIN_WATCH_INTERVAL_MS && ms <= MAX_WATCH_HOURS * 60 * MINUTE_MS)) {
    throw new WatchError(`${name} must be between 1 and ${MAX_WATCH_HOURS * 60}.`);
  }
  return ms;
}

export function parseWatchInput(raw: unknown, cwd: string, home = homedir()): WatchInput {
  const params = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const title = text(params.title, "title", 120);
  const instruction = text(params.instruction, "instruction");
  const everyMs = minutes(params.every_minutes, "every_minutes");
  const quietMs = minutes(params.quiet_minutes, "quiet_minutes");
  const durationMs =
    minutes(
      typeof params.max_hours === "number" ? params.max_hours * 60 : params.max_hours,
      "max_hours, in minutes,",
    ) ?? DEFAULT_WATCH_HOURS * 60 * MINUTE_MS;
  const contains =
    params.contains === undefined
      ? []
      : (Array.isArray(params.contains) ? params.contains : [params.contains]).map((entry) =>
          text(entry, "contains", 200),
        );
  if (contains.length > 10) throw new WatchError("contains takes at most 10 texts.");
  const onChange = params.on_change === true;
  let file: WatchFile | undefined;
  if (params.path !== undefined) {
    const path = text(params.path, "path");
    if (contains.length === 0 && !onChange && quietMs === undefined) {
      throw new WatchError("path needs contains, on_change or quiet_minutes.");
    }
    const expanded = path === "~" || path.startsWith("~/") ? join(home, path.slice(1)) : path;
    file = {
      path: isAbsolute(expanded) ? expanded : resolve(cwd, expanded),
      ...(contains.length > 0 ? { contains } : {}),
      ...(onChange ? { onChange } : {}),
      ...(quietMs === undefined ? {} : { quietMs }),
    };
  } else if (contains.length > 0 || onChange || quietMs !== undefined) {
    throw new WatchError("contains, on_change and quiet_minutes need path.");
  }
  const pid = params.pid;
  if (pid !== undefined && (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 1)) {
    throw new WatchError("pid must be a process number.");
  }
  if (everyMs === undefined && !file && pid === undefined) {
    throw new WatchError("Give at least one of every_minutes, path or pid.");
  }
  return {
    title,
    instruction,
    durationMs,
    ...(everyMs === undefined ? {} : { everyMs }),
    ...(file ? { file } : {}),
    ...(pid === undefined ? {} : { pid }),
  };
}

/** Is the agent answering a watch's wake rather than the user? */
export function wokenByWatch(ctx: Pick<ExtensionContext, "sessionManager">): boolean {
  for (const entry of [...ctx.sessionManager.getBranch()].reverse()) {
    if (entry.type !== "message" || entry.message.role !== "user") continue;
    const content = entry.message.content;
    const first =
      typeof content === "string"
        ? content
        : content.map((part) => (part.type === "text" ? part.text : "")).join("");
    // A watch's message goes to the assistant in charge as is; nothing comes before its prefix.
    return first.trimStart().startsWith(WATCH_MESSAGE_PREFIX);
  }
  return false;
}

function reply(message: string, details: Record<string, unknown> = {}) {
  return { content: [{ type: "text" as const, text: message }], details };
}

export function createWatchTools(deps: WatchesExtensionDeps): readonly WatchTool[] {
  const start: WatchTool = {
    name: "start_watch",
    label: mainT("tool.label.startWatch"),
    description: `Follow a long job on your own: end your turn, and Jarvis wakes you in this discussion when something happens. Triggers can be combined: every_minutes; path with contains, on_change or quiet_minutes; pid. A watch is temporary (max_hours) and works while Jarvis is open. It gives you no extra rights: actions that need the user's approval still do, except one exact repair_command the user approves when the watch starts.`,
    promptSnippet:
      "start_watch: get woken in this discussion while a long job runs (timer, log text, silent log, end of a process).",
    promptGuidelines: [
      "When you leave a job running after your turn (upload, build, script, download) or the user asks you to follow something, call start_watch yourself, without asking first. Never say you cannot follow up unless the user writes.",
      "Prefer events to a short timer: contains with the texts that mean success or failure, quiet_minutes to notice a stuck job, pid for its end. Add every_minutes only for regular progress reports.",
      "Write the instruction for later: what to check, what to repair and how, when it is finished. Do not wait with sleep in a command.",
      "Tell the user what you follow and until when, and which repairs would still wait for their approval if they are away.",
      "When the job may need a restart that requires approval, such as a host_command, pass it as repair_command while the user is there: they approve that exact command once for this watch. Write it in full with absolute paths: no variables, wildcards or cd. Then run it word for word, with host_command or bash as approved.",
      "If repair_command is refused, start the watch again without it, and tell the user what will wait for them.",
      "Use create_scheduled_task, not a watch, for habits that must last (each day, each week).",
    ],
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short name, shown to the user." },
        instruction: { type: "string", description: "What to do at each wake." },
        every_minutes: { type: "number", description: "Wake at this interval. Minimum 1." },
        path: { type: "string", description: "File or folder of this computer to follow." },
        contains: {
          type: "array",
          items: { type: "string" },
          description: "Wake when one of these texts is added to the file (any case).",
        },
        on_change: {
          type: "boolean",
          description: "Wake when path appears, changes or disappears.",
        },
        quiet_minutes: {
          type: "number",
          description: "Wake when path has not changed for this long.",
        },
        pid: { type: "number", description: "Wake when this process ends." },
        repair_command: {
          type: "string",
          description: `One exact command the user approves now, so that you can run it at a wake (at most ${MAX_WATCH_REPAIRS} times) while they are away.`,
        },
        repair_outside_sandbox: {
          type: "boolean",
          description: "true: repair_command runs with host_command; otherwise with bash.",
        },
        max_hours: {
          type: "number",
          description: `End of the watch. Default ${DEFAULT_WATCH_HOURS}, at most ${MAX_WATCH_HOURS}.`,
        },
      },
      required: ["title", "instruction"],
    },
    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const repair = deps.approvedRepair(toolCallId);
      if (repairRequest(params) && !repair) {
        throw new WatchError("repair_command was not approved by the user.");
      }
      const { watch, alreadyThere } = await deps
        .service()
        .create(deps.threadRef(ctx), parseWatchInput(params, ctx.cwd), wokenByWatch(ctx), repair);
      const present =
        alreadyThere.length > 0
          ? ` Already in the file, and not reported again: ${alreadyThere.join(", ")}. Check now whether that settles it.`
          : "";
      const approved = repair
        ? ` The user approved this repair for the watch, at most ${MAX_WATCH_REPAIRS} times, with ${repair.tool}: ${repair.command}`
        : "";
      return reply(`Watch ${watch.id} started, until ${watch.expiresAt}.${present}${approved}`, {
        watchId: watch.id,
      });
    },
  };
  const list: WatchTool = {
    name: "list_watches",
    label: mainT("tool.label.listWatches"),
    description: "List the watches of this discussion.",
    promptSnippet: "list_watches: the watches of this discussion.",
    parameters: { type: "object", properties: {} },
    async execute(_id, _params, _signal, _onUpdate, ctx) {
      const watches = deps.service().list(deps.threadRef(ctx).sessionId);
      return reply(
        watches.length === 0
          ? "No watch."
          : watches
              .map((w) => `${w.id} · ${w.title} · until ${w.expiresAt} · ${w.wakes} wakes`)
              .join("\n"),
      );
    },
  };
  const stop: WatchTool = {
    name: "stop_watch",
    label: mainT("tool.label.stopWatch"),
    description: "Stop a watch of this discussion, once the job it follows is over.",
    promptSnippet: "stop_watch: stop a watch once its job is over.",
    parameters: {
      type: "object",
      properties: { watch_id: { type: "string" } },
      required: ["watch_id"],
    },
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const id = text((params as Record<string, unknown> | null)?.watch_id, "watch_id");
      const removed = await deps.service().remove(deps.threadRef(ctx).sessionId, id);
      return reply(removed ? "Watch stopped." : "No such watch in this discussion.");
    },
  };
  return [start, list, stop];
}

export function createWatchesExtension(deps: WatchesExtensionDeps): ExtensionFactory {
  return (pi) => {
    for (const tool of createWatchTools(deps)) pi.registerTool(tool);
  };
}
