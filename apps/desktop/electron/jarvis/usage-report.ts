/**
 * The user's consumption for the account menu (issue #49), read from the Pi session files under
 * the agent directory. Only this computer's files are read; nothing is sent anywhere.
 */
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

import type { UsageReport, UsageTotals } from "../../contracts/account";

const DAY_MS = 24 * 60 * 60 * 1000;

type MutableTotals = { -readonly [K in keyof UsageTotals]: UsageTotals[K] };

const empty = (): MutableTotals => ({
  replies: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  costUsd: 0,
  unpriced: 0,
});

type ReplyUsage = Omit<UsageTotals, "replies" | "unpriced">;

const localDay = (at: Date): string =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

export async function buildUsageReport(
  sessionsDir: string,
  now: Date = new Date(),
): Promise<UsageReport> {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const since7 = now.getTime() - 7 * DAY_MS;
  const since30 = now.getTime() - 30 * DAY_MS;
  const today = empty();
  const last7Days = empty();
  const last30Days = empty();
  const byModel = new Map<string, MutableTotals>();
  const byProject = new Map<string, MutableTotals>();
  const byDay = new Map<string, MutableTotals>();
  for (let back = 29; back >= 0; back -= 1) {
    const day = new Date(startOfToday);
    day.setDate(day.getDate() - back);
    byDay.set(localDay(day), empty());
  }
  const addTo = (map: Map<string, MutableTotals>, key: string, usage: ReplyUsage) => {
    const totals = map.get(key) ?? empty();
    add(totals, usage);
    map.set(key, totals);
  };

  for (const file of await sessionFiles(sessionsDir)) {
    // A file untouched for 30 days holds nothing for this report.
    const info = await stat(file).catch(() => undefined);
    if (!info || info.mtimeMs < since30) continue;
    const lines = createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity });
    let project = "?";
    for await (const line of lines) {
      if (project === "?" && line.includes('"session"')) project = sessionFolder(line) ?? project;
      if (!line.includes('"assistant"') || !line.includes('"usage"')) continue;
      const reply = parseReply(line);
      if (!reply || reply.at < since30 || reply.at > now.getTime()) continue;
      add(last30Days, reply.usage);
      if (reply.at >= since7) add(last7Days, reply.usage);
      if (reply.at >= startOfToday.getTime()) add(today, reply.usage);
      addTo(byModel, reply.model, reply.usage);
      addTo(byProject, project, reply.usage);
      const day = byDay.get(localDay(new Date(reply.at)));
      if (day) add(day, reply.usage);
    }
  }

  return {
    generatedAt: now.toISOString(),
    today,
    last7Days,
    last30Days,
    byModel: [...byModel.entries()]
      .map(([model, totals]) => ({ model, ...totals }))
      .sort(mostUsedFirst),
    byProject: [...byProject.entries()]
      .map(([project, totals]) => ({ project, ...totals }))
      .sort(mostUsedFirst),
    byDay: [...byDay.entries()].map(([day, totals]) => ({ day, ...totals })),
  };
}

function mostUsedFirst(a: UsageTotals, b: UsageTotals): number {
  return b.input + b.output - (a.input + a.output);
}

/** The folder a Pi session ran in, from its first line. */
function sessionFolder(line: string): string | undefined {
  try {
    const entry: unknown = JSON.parse(line);
    return isRecord(entry) && entry.type === "session" && typeof entry.cwd === "string"
      ? entry.cwd
      : undefined;
  } catch {
    return undefined;
  }
}

async function sessionFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sessionFiles(path)));
    else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path);
  }
  return files;
}

function parseReply(line: string): { at: number; model: string; usage: ReplyUsage } | undefined {
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isRecord(entry) || entry.type !== "message" || !isRecord(entry.message)) return undefined;
  const message = entry.message;
  if (message.role !== "assistant" || !isRecord(message.usage)) return undefined;
  const at =
    typeof message.timestamp === "number"
      ? message.timestamp
      : typeof entry.timestamp === "string"
        ? Date.parse(entry.timestamp)
        : Number.NaN;
  if (!Number.isFinite(at)) return undefined;
  const usage = message.usage;
  return {
    at,
    model:
      typeof message.provider === "string" && typeof message.model === "string"
        ? `${message.provider}:${message.model}`
        : typeof message.model === "string"
          ? message.model
          : "?",
    usage: {
      input: count(usage.input),
      output: count(usage.output),
      cacheRead: count(usage.cacheRead),
      cacheWrite: count(usage.cacheWrite),
      costUsd: isRecord(usage.cost) ? count(usage.cost.total) : 0,
    },
  };
}

function add(totals: MutableTotals, usage: ReplyUsage): void {
  totals.replies += 1;
  totals.input += usage.input;
  totals.output += usage.output;
  totals.cacheRead += usage.cacheRead;
  totals.cacheWrite += usage.cacheWrite;
  totals.costUsd += usage.costUsd;
  if (usage.costUsd === 0 && usage.input + usage.output > 0) totals.unpriced += 1;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
