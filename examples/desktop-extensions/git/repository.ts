import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { GitCommit, GitFile, GitState } from "./contract.ts";

// Every command has a fixed shape: paths follow `--`, branch names are checked, and nothing here
// can rewrite history (no amend, rebase, reset, force or tag).

const TIMEOUT_MS = 30_000;
const NETWORK_TIMEOUT_MS = 180_000;
const MAX_OUTPUT = 16 * 1024 * 1024;
const COMMITS = 30;
const SEPARATOR = "\u001f";

export type Snapshot = Pick<
  GitState,
  "branch" | "branches" | "upstream" | "remote" | "ahead" | "behind" | "files" | "commits"
>;

export class Repository {
  private readonly cwd: string;
  private readonly signal: AbortSignal;

  constructor(cwd: string, signal: AbortSignal) {
    this.cwd = cwd;
    this.signal = signal;
  }

  async read(): Promise<Snapshot> {
    const [status, branches] = await Promise.all([
      this.git(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]),
      this.git(["for-each-ref", "--format=%(refname:short)", "refs/heads"]),
    ]);
    const parsed = parseStatus(status);
    const remoteName = parsed.upstream?.split("/")[0] ?? (await this.defaultRemote());
    const [commits, remote] = await Promise.all([
      this.commits(parsed.upstream),
      remoteName ? this.remote(remoteName) : null,
    ]);
    return { ...parsed, branches: branches.split("\n").filter(Boolean), commits, remote };
  }

  private async defaultRemote(): Promise<string | null> {
    const remotes = (await this.git(["remote"])).split("\n").filter(Boolean);
    return remotes.includes("origin") ? "origin" : (remotes[0] ?? null);
  }

  private async remote(name: string): Promise<string> {
    const url = (await this.git(["remote", "get-url", "--push", name]).catch(() => "")).trim();
    return `${name}${url ? ` (${remoteHost(url)})` : ""}`;
  }

  private async commits(upstream: string | null): Promise<GitCommit[]> {
    const format = `--format=%H${SEPARATOR}%s${SEPARATOR}%an${SEPARATOR}%aI`;
    const log = await this.git(["log", `-${COMMITS}`, format]).catch(() => "");
    const local = new Set(
      upstream
        ? (await this.git(["rev-list", `--max-count=${COMMITS}`, "@{upstream}..HEAD"])).split("\n")
        : [],
    );
    return log
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash = "", subject = "", author = "", date = ""] = line.split(SEPARATOR);
        return { hash, subject, author, date, local: local.has(hash) };
      });
  }

  async stage(paths: string[], staged: boolean): Promise<void> {
    if (paths.length === 0) return;
    if (staged) await this.git(["add", "--all", "--", ...paths]);
    else if (await this.hasCommits()) await this.git(["restore", "--staged", "--", ...paths]);
    else await this.git(["rm", "--cached", "-r", "--quiet", "--", ...paths]);
  }

  private hasCommits(): Promise<boolean> {
    return this.git(["rev-parse", "--verify", "--quiet", "HEAD"]).then(
      () => true,
      () => false,
    );
  }

  async commit(message: string): Promise<void> {
    const text = message.trim();
    if (!text) throw new Error("Écrivez un message avant de valider.");
    await this.git(["commit", "--file=-"], { input: text });
  }

  async fetch(): Promise<void> {
    await this.git(["fetch", "--prune"], { network: true });
  }

  /** Only when it adds commits on top: a divergence is left to the user. */
  async pull(): Promise<void> {
    await this.git(["pull", "--ff-only"], { network: true });
  }

  async push(): Promise<void> {
    const { branch, upstream } = parseStatus(
      await this.git(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=no"]),
    );
    if (!branch) throw new Error("Aucune branche active : créez-en une avant d'envoyer.");
    if (upstream) {
      await this.git(["push"], { network: true });
      return;
    }
    const remote = await this.defaultRemote();
    if (!remote) throw new Error("Ce dépôt n'a pas de dépôt distant.");
    await this.git(["push", "--set-upstream", remote, branch], { network: true });
  }

  async switchTo(branch: string): Promise<void> {
    await this.checkBranch(branch);
    await this.git(["switch", "--no-guess", branch]);
  }

  async create(branch: string): Promise<void> {
    await this.checkBranch(branch);
    await this.git(["switch", "--create", branch]);
  }

  private async checkBranch(branch: string): Promise<void> {
    if (branch.startsWith("-")) throw new Error("Nom de branche invalide.");
    await this.git(["check-ref-format", "--branch", branch]).catch(() => {
      throw new Error("Nom de branche invalide.");
    });
  }

  /** What the commit will hold, for the agent that writes its message. */
  async stagedSummary(): Promise<string> {
    const stat = await this.git(["diff", "--cached", "--stat"]);
    if (!stat.trim()) throw new Error("Indexez d'abord les fichiers à valider.");
    return stat.trim().slice(0, 4_000);
  }

  private git(
    args: string[],
    options: { input?: string; network?: boolean } = {},
  ): Promise<string> {
    this.signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const child = execFile(
        "git",
        options.network ? [...gatewayOptions(), ...args] : args,
        {
          cwd: this.cwd,
          signal: this.signal,
          timeout: options.network ? NETWORK_TIMEOUT_MS : TIMEOUT_MS,
          maxBuffer: MAX_OUTPUT,
          encoding: "utf8",
          // Never wait for a password nobody can type; credential helpers and SSH keys still work.
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: "0",
            LC_ALL: "C",
            ...(options.network
              ? { GIT_SSH_COMMAND: sshCommand(), ELECTRON_RUN_AS_NODE: "1" }
              : {}),
          },
        },
        (error, stdout, stderr) => {
          if (!error) resolve(stdout);
          else if (this.signal.aborted) reject(this.signal.reason as Error);
          else reject(new Error(describeFailure(error, String(stderr))));
        },
      );
      if (options.input !== undefined) child.stdin?.end(options.input);
    });
  }
}

/**
 * Inside Jarvis, every connection goes through its network gateway: it applies the user's network
 * rules and tells them about the attempt. Outside Jarvis, Git connects as usual.
 */
function gatewayOptions(): string[] {
  const proxy = process.env.JARVIS_NETWORK_PROXY;
  // git:// has no proxy support here, so it could only go around the gateway.
  return proxy ? ["-c", `http.proxy=${proxy}`, "-c", "protocol.git.allow=never"] : [];
}

function sshCommand(): string {
  const ssh = "ssh -o BatchMode=yes";
  if (!process.env.JARVIS_NETWORK_PROXY) return ssh;
  const script = fileURLToPath(new URL("./ssh-proxy.mjs", import.meta.url));
  return `${ssh} -o 'ProxyCommand="${process.execPath}" "${script}" %h %p'`;
}

export function describeFailure(error: Error, stderr: string): string {
  if ((error as NodeJS.ErrnoException).code === "ENOENT")
    return "Git n'est pas installé sur ce poste. Installez le programme « git », puis actualisez.";
  const text = stderr.trim();
  if (/not a git repository/i.test(text)) return "Ce dossier n'est pas un dépôt Git.";
  if (/please tell me who you are|empty ident/i.test(text))
    return "Git ne connaît pas votre nom. Configurez user.name et user.email.";
  if (/blocked by jarvis|CONNECT tunnel failed, response 403|HTTP code 403 from proxy/i.test(text))
    return "Vos réglages réseau bloquent le dépôt distant. Autorisez son adresse dans Réglages › Réseau.";
  if (/could not read username|permission denied|authentication failed/i.test(text))
    return "Le dépôt distant refuse l'accès. Vérifiez votre identifiant Git ou votre clé SSH.";
  if (/not possible to fast-forward|divergent/i.test(text))
    return "Votre branche et le dépôt distant ont divergé. Fusionnez depuis un terminal ou demandez à l'agent.";
  if (/rejected|non-fast-forward/i.test(text))
    return "Le dépôt distant a des commits que vous n'avez pas. Récupérez-les d'abord.";
  if (/would be overwritten/i.test(text))
    return "Des modifications non validées seraient perdues. Validez-les d'abord.";
  return text.replace(/:\/\/[^@/\s]+@/g, "://").slice(0, 500) || error.message;
}

/** The host a push reaches, never the user name, password or token an address may hold. */
export function remoteHost(url: string): string {
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)/.exec(url);
  if (scp?.[1]) return scp[1];
  try {
    return new URL(url).hostname || "dossier local";
  } catch {
    return "dossier local";
  }
}

export function parseStatus(
  output: string,
): Pick<GitState, "branch" | "upstream" | "ahead" | "behind" | "files"> {
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const files: GitFile[] = [];
  const records = output.split("\0");
  for (let index = 0; index < records.length; index += 1) {
    const line = records[index] ?? "";
    if (line.startsWith("# branch.head ")) {
      const name = line.slice(14);
      branch = name === "(detached)" ? null : name;
    } else if (line.startsWith("# branch.upstream ")) upstream = line.slice(18);
    else if (line.startsWith("# branch.ab ")) {
      const match = /\+(\d+) -(\d+)/.exec(line);
      ahead = Number(match?.[1] ?? 0);
      behind = Number(match?.[2] ?? 0);
    } else if (line.startsWith("? ")) {
      files.push({
        path: line.slice(2),
        from: null,
        staged: false,
        partial: false,
        kind: "added",
      });
    } else if (/^[12u] /.test(line)) {
      const fields = line.split(" ");
      const type = fields[0];
      const [index_ = ".", tree = "."] = fields[1] ?? "..";
      const path = fields.slice(type === "1" ? 8 : type === "2" ? 9 : 10).join(" ");
      let from: string | null = null;
      if (type === "2") {
        index += 1;
        from = records[index] ?? null;
      }
      const code = index_ === "." ? tree : index_;
      files.push({
        path,
        from,
        staged: type !== "u" && index_ !== ".",
        partial: type !== "u" && index_ !== "." && tree !== ".",
        kind:
          type === "u"
            ? "conflict"
            : type === "2"
              ? "renamed"
              : code === "A"
                ? "added"
                : code === "D"
                  ? "deleted"
                  : "modified",
      });
    }
  }
  return { branch, upstream, ahead, behind, files };
}
