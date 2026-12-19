import type { Timestamp } from "./types.js";

/** Token counts in one of pi's usage buckets. */
export interface SessionTokenCounts {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

export interface SessionContextUsage {
  /** Tokens the next request will carry; null right after compaction until the model replies. */
  readonly tokens: number | null;
  readonly contextWindow: number;
  /** Token count at which pi compacts automatically; absent when auto-compaction is off. */
  readonly compactAtTokens?: number;
}

/**
 * What is known about the provider's prompt cache for the current model. Both
 * times are absolute so readers can count down without new snapshots; pi can
 * stop warming without an event, so a past `nextRefreshAt` means no refresh is
 * coming and `expiresAt` applies.
 */
export interface SessionPromptCache {
  /** Cache lifetime the model declares; absent when it declares none, so expiry is unknowable. */
  readonly lifetimeSeconds?: number;
  /** When the entry lapses unless touched; absent when the model declares no cache lifetime. */
  readonly expiresAt?: Timestamp;
  /** When pi's cache warmer plans its next refresh; absent when warming is not scheduled. */
  readonly nextRefreshAt?: Timestamp;
}

/** One provider-reported plan limit window, such as a 5-hour or weekly limit. */
export interface SessionPlanLimit {
  readonly windowMinutes: number;
  readonly usedPercent: number;
  readonly resetsAt?: Timestamp;
}

export interface SessionPlanLimits {
  readonly provider: string;
  readonly limits: readonly SessionPlanLimit[];
  readonly reportedAt: Timestamp;
}

/** Context, cache and usage for one session, read from pi at turn boundaries. */
export interface SessionUsageSnapshot {
  readonly context?: SessionContextUsage;
  /** Prompt tokens of the latest reply, for the cache hit rate. */
  readonly lastTurn?: SessionTokenCounts;
  readonly cache: SessionPromptCache;
  /** Totals for the whole session, including compaction and cache-warming requests. */
  readonly totals: SessionTokenCounts & { readonly cost: number };
  /** True when the provider bills through a subscription, so `totals.cost` is not money spent. */
  readonly subscription: boolean;
  readonly planLimits?: SessionPlanLimits;
}

/** Totals of one turn: a user message and every assistant reply until the next one (issue #24). */
export interface SessionTurnStats {
  /** The user message's persisted entry id, as transcript rows carry it in sourceMessageId. */
  readonly userMessageId: string;
  readonly provider?: string;
  readonly model?: string;
  readonly tokens: SessionTokenCounts;
  readonly costUsd: number;
  /** From the user message to the last reply; absent while no reply exists. */
  readonly durationMs?: number;
  readonly toolCalls: number;
}

/** A source of the context (issue #82). */
export type SessionContextPartKind =
  "system" | "memory" | "skills" | "tools" | "messages" | "toolResults" | "attachments" | "summary";

export interface SessionContextPart {
  readonly kind: SessionContextPartKind;
  readonly tokens: number;
}

/**
 * What fills the context of the next request (issue #82): its parts, whose sum is the gauge's
 * count, and the raw request content, for the context panel and its export.
 */
export interface SessionContextDetails {
  /** The gauge's count; when pi does not know it (right after compaction), the parts' estimate. */
  readonly tokens: number;
  readonly contextWindow: number;
  readonly compactAtTokens?: number;
  /** True when no reply measured the context yet: every number is an estimate. */
  readonly estimated: boolean;
  readonly parts: readonly SessionContextPart[];
  readonly compacting: boolean;
  /** Per turn and for the whole session, as the provider reported them. */
  readonly turns: readonly SessionTurnStats[];
  readonly totals: SessionTokenCounts;
  /** What the model receives: the system prompt, the declared tools and the messages. */
  readonly raw: {
    readonly systemPrompt: string;
    readonly tools: readonly {
      readonly name: string;
      readonly description: string;
      readonly parameters: unknown;
    }[];
    readonly messages: readonly unknown[];
  };
}
