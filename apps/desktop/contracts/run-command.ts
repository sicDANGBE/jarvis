/** A command proposed by the agent, run at the user's request (issue #23). */
export type RunCommandResult =
  | { readonly status: "declined" }
  | {
      readonly status: "ran";
      readonly exitCode: number | null;
      /** Combined stdout and stderr, the end kept when too long, secrets masked. */
      readonly output: string;
      readonly truncated: boolean;
      readonly timedOut: boolean;
    };
