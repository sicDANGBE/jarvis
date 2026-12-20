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

/** Where the in-app update stands (issue #35). */
export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "ready"
  | "installing"
  | "no-source"
  | "error";

export interface AppUpdateState {
  readonly status: AppUpdateStatus;
  readonly currentVersion: string;
  readonly channel: "stable" | "nightly";
  /** The version offered, being downloaded or ready to install. */
  readonly version?: string;
  readonly notes?: string;
  /** The publisher or the agency requires it: it installs at the next quiet moment. */
  readonly forced?: boolean;
  /** Download progress, 0 to 1. */
  readonly progress?: number;
  /** Where the update comes from: GitHub over the Internet, or the agency's update server. */
  readonly source?: "github" | "server";
  readonly error?: string;
  readonly checkedAt?: string;
  /** Jarvis can replace itself (installed with install.sh, or run as an AppImage). */
  readonly canInstall: boolean;
}
