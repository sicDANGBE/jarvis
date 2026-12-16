import { defineService, type Context, type ReplicatedState } from "@earendil-works/chord";

export interface GitFile {
  path: string;
  /** Former path of a renamed file. */
  from: string | null;
  staged: boolean;
  /** Some of the file's changes are staged, some are not. */
  partial: boolean;
  kind: "added" | "modified" | "deleted" | "renamed" | "conflict";
}

export interface GitCommit {
  hash: string;
  subject: string;
  author: string;
  date: string;
  /** Not on the upstream branch yet. */
  local: boolean;
}

export interface GitState {
  status: "loading" | "ready" | "error";
  /** The operation running, in words; null when idle. */
  busy: string | null;
  branch: string | null;
  branches: string[];
  /** `origin/main`, or null when the branch was never pushed. */
  upstream: string | null;
  /** Where a push goes: the remote's name and host, without any credential. */
  remote: string | null;
  ahead: number;
  behind: number;
  files: GitFile[];
  commits: GitCommit[];
  /** The message the agent suggested, until it is used. */
  suggestion: string | null;
  notice: string | null;
  error: string | null;
}

export type GitAction =
  | { type: "refresh" }
  | { type: "stage"; paths: string[]; staged: boolean }
  | { type: "commit"; message: string }
  | { type: "fetch" }
  | { type: "pull" }
  | { type: "push" }
  | { type: "switch"; branch: string }
  | { type: "create"; branch: string }
  | { type: "suggest" };

export interface GitService {
  state: ReplicatedState<GitState>;
  run(action: GitAction, context: Context): Promise<void>;
}

export const Git = defineService<GitService>("jarvis.git.v1");

export function initialState(): GitState {
  return {
    status: "loading",
    busy: null,
    branch: null,
    branches: [],
    upstream: null,
    remote: null,
    ahead: 0,
    behind: 0,
    files: [],
    commits: [],
    suggestion: null,
    notice: null,
    error: null,
  };
}
