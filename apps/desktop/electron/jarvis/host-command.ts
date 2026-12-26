/**
 * Commande lancée sur le poste, hors du bac à sable (issue #79).
 *
 * Le bac à sable (#55) protège le coffre, les identifiants et le reste de `$HOME`, mais certaines
 * tâches demandent le poste lui-même (services, Docker, fichiers hors des dossiers ouverts…).
 * L'outil `host_command` les permet **seulement avec l'accord de l'utilisateur, à chaque fois** :
 * la validation des actions (#53) le classe « humain obligatoire » (même en accès complet ; seule
 * exception, la commande exacte accordée d'avance pour une veille, voir `watch-repairs.ts`), les règles plancher s'appliquent (`sudo`, fichiers de Jarvis refusés), et
 * l'agence peut l'interdire (réglage `sandbox.hostCommands`). Les variables dont le nom évoque un
 * secret ne sont pas transmises ; `HTTPS_PROXY` pointe vers la passerelle pour les outils qui le
 * respectent.
 */
import { spawn } from "node:child_process";

import type {
  ExtensionAPI,
  ExtensionFactory,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";

import { mainT } from "../i18n/main-messages";

export const HOST_COMMAND_TOOL = "host_command";
const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 600_000;
const MAX_OUTPUT = 30_000;
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH|COOKIE|SESSION|CREDENTIAL/i;

/** The environment of a host command: the user's, without secret-like variables. */
export function hostEnv(
  env: NodeJS.ProcessEnv,
  extra: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !SECRET_NAME.test(name)) result[name] = value;
  }
  return { ...result, ...extra };
}

/** A long output keeps its beginning and its end. */
export function truncateMiddle(text: string, max = MAX_OUTPUT): string {
  if (text.length <= max) return text;
  const half = Math.floor(max / 2);
  const omitted = text.length - 2 * half;
  return `${text.slice(0, half)}\n[… ${omitted} characters omitted …]\n${text.slice(-half)}`;
}

export interface HostCommandResult {
  readonly output: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
}

/** Runs `command` with bash in `cwd`; never throws for a failing command. */
export function runHostCommand(options: {
  readonly command: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly env: Record<string, string>;
  readonly signal?: AbortSignal;
}): Promise<HostCommandResult> {
  return new Promise((resolve) => {
    const child = spawn("/bin/bash", ["-c", options.command], {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
      ...(options.signal ? { signal: options.signal } : {}),
    });
    let output = "";
    const collect = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      // Keep memory bounded: the middle of a huge output is dropped anyway.
      if (output.length > MAX_OUTPUT * 4) output = truncateMiddle(output, MAX_OUTPUT * 2);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, options.timeoutMs);
    const finish = (exitCode: number | null) => {
      clearTimeout(timer);
      resolve({ output: truncateMiddle(output), exitCode, timedOut });
    };
    child.on("close", (code) => finish(code));
    child.on("error", (error) => {
      output += String(error);
      finish(null);
    });
  });
}

export interface HostCommandDeps {
  /** False when the agency turned host commands off. */
  readonly enabled: () => boolean;
  /** Variables added to every host command (the gateway's proxy). */
  readonly extraEnv: () => Readonly<Record<string, string>>;
}

type HostCommandDetails = { readonly exitCode?: number | null };

export function createHostCommandTool(
  deps: HostCommandDeps,
): ToolDefinition<any, HostCommandDetails> {
  return {
    name: HOST_COMMAND_TOOL,
    label: mainT("tool.label.hostCommand"),
    // Alone in its batch: nothing changes the approved script between the check and the run.
    executionMode: "sequential",
    description:
      "Run a shell command on the user's computer itself, outside the command sandbox. The user sees the exact command and your reason, and approves or refuses it every time (except a repair_command already approved for a running watch). Use it only when a command must reach what the sandbox hides (system services, Docker, files outside the opened folders), never for secrets or credentials.",
    promptSnippet:
      "host_command: run a command on the computer outside the sandbox, after the user approves it.",
    promptGuidelines: [
      "Try bash first. Use host_command only when bash failed because of the sandbox, or the task needs the computer itself.",
      "Give a short reason the user understands; one command per call.",
    ],
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "The bash command to run." },
        reason: { type: "string", description: "Why it must run outside the sandbox." },
        timeout: { type: "number", description: "Seconds before it is stopped (default 120)." },
      },
      required: ["command", "reason"],
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      if (!deps.enabled()) throw new Error(mainT("hostCommand.disabled"));
      const raw =
        typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
      const command = typeof raw.command === "string" ? raw.command.trim() : "";
      if (!command) throw new Error("command is required.");
      const seconds = typeof raw.timeout === "number" && raw.timeout > 0 ? raw.timeout : 0;
      const timeoutMs = seconds ? Math.min(seconds * 1000, MAX_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
      const result = await runHostCommand({
        command,
        cwd: ctx.cwd,
        timeoutMs,
        env: hostEnv(process.env, deps.extraEnv()),
        ...(signal ? { signal } : {}),
      });
      const status = result.timedOut
        ? `Stopped after ${Math.round(timeoutMs / 1000)} s.`
        : `Exit code: ${result.exitCode ?? "none"}`;
      return {
        content: [{ type: "text", text: `${result.output}\n${status}`.trim() }],
        details: { exitCode: result.exitCode },
      };
    },
  };
}

export function createHostCommandExtension(deps: HostCommandDeps): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    pi.registerTool(createHostCommandTool(deps));
  };
}
