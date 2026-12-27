/**
 * Exécution d'une commande proposée par l'agent (issue #23, mode développeur).
 *
 * La commande tourne dans le dossier de la discussion avec `bash -lc`, sans entrée standard, avec
 * un délai maximal ; sorties standard et d'erreur sont réunies. On garde la fin de la sortie
 * (c'est là que sont les erreurs) et on y masque les secrets du coffre avant qu'elle reparte vers
 * l'agent. La confirmation de l'utilisateur est demandée par l'appelant.
 */
import { spawn } from "node:child_process";

export const MAX_COMMAND_LENGTH = 8000;
const KEPT_OUTPUT = 8000;
const MAX_BUFFER = 1024 * 1024;

export interface CommandRun {
  readonly exitCode: number | null;
  readonly output: string;
  readonly truncated: boolean;
  readonly timedOut: boolean;
}

export function validateCommand(command: string): string {
  const trimmed = command.trim();
  if (!trimmed) throw new Error("Commande vide.");
  if (trimmed.length > MAX_COMMAND_LENGTH) throw new Error("Commande trop longue.");
  if (trimmed.includes("\0")) throw new Error("Commande invalide.");
  return trimmed;
}

export function runCommand(options: {
  readonly command: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly redact?: (text: string) => string;
  /** Extra variables, e.g. an automation's trigger data (issue #84). */
  readonly env?: Readonly<Record<string, string>>;
  /** Wraps the argv, e.g. to run it in the sandbox (issue #55). */
  readonly wrap?: (argv: readonly string[]) => readonly string[];
}): Promise<CommandRun> {
  return new Promise((resolve, reject) => {
    const argv = options.wrap
      ? options.wrap(["/bin/bash", "-lc", options.command])
      : ["/bin/bash", "-lc", options.command];
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: options.env ? { ...process.env, ...options.env } : process.env,
    });
    let output = "";
    let dropped = false;
    const collect = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > MAX_BUFFER) {
        output = output.slice(-MAX_BUFFER);
        dropped = true;
      }
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2000).unref();
    }, options.timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const truncated = dropped || output.length > KEPT_OUTPUT;
      const kept = output.length > KEPT_OUTPUT ? output.slice(-KEPT_OUTPUT) : output;
      resolve({
        exitCode: code,
        output: options.redact ? options.redact(kept) : kept,
        truncated,
        timedOut,
      });
    });
  });
}
