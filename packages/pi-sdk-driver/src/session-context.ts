import { estimateTokens, type AgentSession } from "@earendil-works/pi-coding-agent";
import type {
  SessionContextDetails,
  SessionContextPart,
  SessionContextPartKind,
} from "@jarvis/session-driver";

import { readSessionUsage, turnStatsFromBranch } from "./session-usage.js";

/** The order the context panel lists the parts in. */
export const CONTEXT_PART_KINDS: readonly SessionContextPartKind[] = [
  "system",
  "memory",
  "skills",
  "tools",
  "summary",
  "messages",
  "toolResults",
  "attachments",
];

interface ContextSource {
  readonly systemPrompt: string;
  readonly tools: readonly {
    readonly name: string;
    readonly description: string;
    readonly parameters: unknown;
  }[];
  readonly messages: readonly unknown[];
}

/**
 * What fills the context of the next request (issue #82). pi measures the whole context (the
 * gauge) from the last reply; it does not split it. Each source is estimated the way pi
 * estimates (characters / 4, a fixed size per image), then the estimates are scaled to the
 * gauge's count so the parts add up to exactly what the gauge shows.
 */
export function readSessionContext(session: AgentSession): SessionContextDetails | undefined {
  const usage = readSessionUsage(session, undefined);
  const context = usage?.context;
  if (!usage || !context) return undefined;
  const active = new Set(session.getActiveToolNames());
  const source: ContextSource = {
    systemPrompt: session.systemPrompt,
    tools: session
      .getAllTools()
      .filter((tool) => active.has(tool.name))
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
    messages: session.sessionManager.buildSessionProjection().messages,
  };
  const estimates = estimateParts(source);
  const estimatedTotal = sumOf(estimates);
  const tokens = context.tokens ?? estimatedTotal;
  return {
    tokens,
    contextWindow: context.contextWindow,
    ...(context.compactAtTokens !== undefined ? { compactAtTokens: context.compactAtTokens } : {}),
    estimated: context.tokens === null,
    parts: scaleParts(estimates, tokens),
    compacting: session.isCompacting,
    turns: turnStatsFromBranch(session.sessionManager.getBranch()),
    totals: {
      input: usage.totals.input,
      output: usage.totals.output,
      cacheRead: usage.totals.cacheRead,
      cacheWrite: usage.totals.cacheWrite,
    },
    raw: {
      systemPrompt: source.systemPrompt,
      tools: source.tools,
      messages: source.messages.flatMap((message) =>
        isRecord(message) && message.role === "system" ? [] : [withoutImageData(message)],
      ),
    },
  };
}

/** Estimated tokens of each source, before scaling. */
export function estimateParts(source: ContextSource): Record<SessionContextPartKind, number> {
  const parts = Object.fromEntries(CONTEXT_PART_KINDS.map((kind) => [kind, 0])) as Record<
    SessionContextPartKind,
    number
  >;
  // pi's structured prompt wraps sections in tags: skills and project instructions are their own.
  let rest = source.systemPrompt;
  for (const [tag, kind] of [
    ["skills", "skills"],
    ["project_context", "memory"],
  ] as const) {
    const pattern = new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, "g");
    for (const match of rest.match(pattern) ?? []) parts[kind] += chars(match.length);
    rest = rest.replace(pattern, "");
  }
  parts.system += chars(rest.length);
  parts.tools += chars(JSON.stringify(source.tools).length);
  for (const message of source.messages) {
    if (!isRecord(message) || typeof message.role !== "string" || message.role === "system") {
      continue;
    }
    const total = estimate(message);
    const role = message.role;
    if (role === "compactionSummary" || role === "branchSummary") {
      parts.summary += total;
    } else if (role === "toolResult" || role === "bashExecution") {
      parts.toolResults += total;
    } else if (role === "user" && Array.isArray(message.content)) {
      const text = estimate({
        ...message,
        content: message.content.filter((block) => !isRecord(block) || block.type !== "image"),
      });
      parts.messages += text;
      parts.attachments += Math.max(0, total - text);
    } else {
      parts.messages += total;
    }
  }
  return parts;
}

/**
 * Scales the estimates to `total` with the largest-remainder method, so the parts are whole
 * numbers that add up to exactly `total`.
 */
export function scaleParts(
  estimates: Record<SessionContextPartKind, number>,
  total: number,
): SessionContextPart[] {
  const sum = sumOf(estimates);
  const target = Math.max(0, Math.round(total));
  if (sum === 0) {
    return CONTEXT_PART_KINDS.map((kind) => ({
      kind,
      tokens: kind === "system" ? target : 0,
    }));
  }
  const exact = CONTEXT_PART_KINDS.map((kind) => (estimates[kind] / sum) * target);
  const floors = exact.map(Math.floor);
  let left = target - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const { index } of order) {
    if (left <= 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    left -= 1;
  }
  return CONTEXT_PART_KINDS.map((kind, index) => ({ kind, tokens: floors[index] ?? 0 }));
}

function estimate(message: Record<string, unknown>): number {
  try {
    return estimateTokens(message as Parameters<typeof estimateTokens>[0]);
  } catch {
    return chars(JSON.stringify(message).length);
  }
}

function chars(count: number): number {
  return Math.ceil(count / 4);
}

function sumOf(parts: Record<SessionContextPartKind, number>): number {
  return CONTEXT_PART_KINDS.reduce((total, kind) => total + parts[kind], 0);
}

/** Images become a short description: the raw view shows what is sent, not megabytes of base64. */
function withoutImageData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutImageData);
  if (!isRecord(value)) return value;
  if (value.type === "image" && typeof value.data === "string") {
    const { data, ...rest } = value;
    return { ...rest, bytes: Math.floor((data.length * 3) / 4) };
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, withoutImageData(item)]),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
