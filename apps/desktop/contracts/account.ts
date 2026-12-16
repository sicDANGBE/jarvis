/** Token and cost totals over a period (issue #49). */
export interface UsageTotals {
  readonly replies: number;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly costUsd: number;
  /** Replies whose model has no known price: the cost leaves them out (issue #77). */
  readonly unpriced: number;
}

/** The user's consumption, read from this computer's Pi sessions only. */
export interface UsageReport {
  readonly generatedAt: string;
  readonly today: UsageTotals;
  readonly last7Days: UsageTotals;
  readonly last30Days: UsageTotals;
  /** Last 30 days per model, most used first. */
  readonly byModel: readonly ({ readonly model: string } & UsageTotals)[];
  /** Last 30 days per folder the conversations ran in, most used first. */
  readonly byProject: readonly ({ readonly project: string } & UsageTotals)[];
  /** One entry per day of the last 30, oldest first, local dates `YYYY-MM-DD`. */
  readonly byDay: readonly ({ readonly day: string } & UsageTotals)[];
}

/** Version and component information for « En savoir plus ». */
export interface AboutInfo {
  readonly version: string;
  readonly electron: string;
  readonly chrome: string;
  readonly node: string;
  readonly pi: string;
  readonly license: string;
}
