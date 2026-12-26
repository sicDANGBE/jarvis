/**
 * Politique de validation des actions de l'agent (issue #53, inspirée d'OpenWorker, MIT).
 *
 * Fonctions pures : classe de risque d'un appel d'outil, couverture d'une commande par des
 * préfixes, règles plancher, et décision selon le mode de la discussion. L'extension
 * (`approvals-extension.ts`) les applique avant chaque outil.
 *
 * Règles plancher, quel que soit le mode :
 * - refus absolu : fichiers de Jarvis (coffre, identifiants, configuration, traces, journal
 *   d'audit) écrits ou cités dans une commande ; `sudo`, `su`, `pkexec` ; écriture hors de
 *   `$HOME` (et du dossier temporaire du système) ;
 * - humain obligatoire : fichiers exécutés plus tard (hooks git, CI, `.envrc`, `AGENTS.md`…),
 *   tâches planifiées, compétences et extensions, envoi hors du poste d'un texte qui ressemble à
 *   un secret, exécution d'un fichier créé par l'agent dans la session.
 *
 * Une veille (`start_watch`) se crée sans accord : elle ne donne aucun droit, voir `watches.ts`.
 * Avec une réparation accordée d'avance (`repair_command`), un humain décide toujours.
 */
import { mainT } from "../i18n/main-messages";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, normalize, resolve, sep } from "node:path";

import type { ApprovalMode, ApprovalsConfig } from "../../contracts/approvals";
import { commandWords, repairRequest, type RepairRequest } from "./watch-repairs";

export type RiskClass = "read" | "write" | "exec" | "network" | "external";

const READ_TOOLS = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "list_threads",
  "read_thread",
  "list_scheduled_tasks",
  // Watches: they grant nothing, only wake the agent in its own discussion, for a limited time.
  "start_watch",
  "list_watches",
  "stop_watch",
  "tool_search",
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
  // Reads the page already open in the built-in browser (issue #28): no network access.
  "browser_read",
  // Reads the document open in the office suite (issue #81).
  "office_read",
  // Reads the text of an image of a granted folder, through the OCR service set in Settings
  // (issue #45); the network gateway still judges and reports that connection.
  "ocr_read",
]);
const WRITE_TOOLS = new Set([
  "write",
  "edit",
  "create_child_thread",
  "send_message_to_thread",
  "archive_child_threads",
  "create_scheduled_task",
  "update_scheduled_task",
  // draw.io (issue #29): a diagram of the discussion's folder, and its export beside it.
  "drawio_open",
  "drawio_export",
  // Office suite (issue #30): a converted document next to its source.
  "office_convert",
  // Office suite (issue #81): a document of the discussion's folder, changed and saved in place.
  "office_open",
  "office_run",
  "office_export",
]);
const EXEC_TOOLS = new Set(["bash", "codemode", "terminal", "host_command"]);
/** Tâches planifiées : toujours un humain (elles agiront plus tard, sans lui). */
const HUMAN_TOOLS = new Set(["create_scheduled_task", "update_scheduled_task"]);

export function riskClass(toolName: string): RiskClass {
  if (READ_TOOLS.has(toolName)) return "read";
  if (WRITE_TOOLS.has(toolName)) return "write";
  if (EXEC_TOOLS.has(toolName)) return "exec";
  if (/fetch|http|web|browser|download/i.test(toolName)) return "network";
  // Outils MCP et inconnus : externes par défaut.
  return "external";
}

/** Une commande couverte par la liste des préfixes autorisés, ou non. */
export function commandAutoAllowed(command: string, prefixes: readonly string[]): boolean {
  if (prefixes.length === 0) return false;
  // Substitutions et redirections : jamais.
  if (/[`$<>]/.test(command)) return false;
  const parts = command
    .split(/&&|\|\||;|\|/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
  if (parts.length === 0) return false;
  return parts.every((part) => {
    const words = part.split(/\s+/);
    const program = words[0] ?? "";
    if (INDIRECT_LAUNCHERS.has(program)) return false;
    if (words.some((word) => word === "-exec" || word === "-delete" || word === "-c")) return false;
    return prefixes.some((prefix) => {
      const expected = prefix.trim().split(/\s+/);
      return expected.length > 0 && expected.every((word, index) => words[index] === word);
    });
  });
}

const INDIRECT_LAUNCHERS = new Set([
  "env",
  "xargs",
  "ssh",
  "docker",
  "podman",
  "npx",
  "pnpx",
  "bunx",
  "sh",
  "bash",
  "zsh",
  "python",
  "python3",
  "node",
  "perl",
  "ruby",
  "eval",
  "exec",
  "nohup",
  "timeout",
  "watch",
]);

/** Fichiers qui s'exécuteront plus tard, hors de la vue de l'utilisateur. */
const EXECUTED_LATER = [
  /(^|\/)\.git\/hooks\//,
  /(^|\/)\.git\/config$/,
  /(^|\/)\.gitattributes$/,
  /(^|\/)\.github\/workflows\//,
  /(^|\/)\.gitlab-ci\.yml$/,
  /(^|\/)\.envrc$/,
  /(^|\/)\.npmrc$/,
  /(^|\/)\.pnpmfile\.cjs$/,
  /(^|\/)\.cargo\/config\.toml$/,
  /(^|\/)\.vscode\/tasks\.json$/,
  /(^|\/)\.pre-commit-config\.yaml$/,
  /(^|\/)\.husky\//,
  /(^|\/)\.devcontainer\//,
  /(^|\/)conftest\.py$/,
  /(^|\/)setup\.py$/,
  /(^|\/)AGENTS\.md$/,
  /(^|\/)CLAUDE\.md$/,
  /(^|\/)\.pi\/(extensions|skills)\//,
  /(^|\/)agent\/(extensions|skills)\//,
];

export interface FloorContext {
  /** `~/.config/Jarvis` : coffre, identifiants, configuration, traces, journal. */
  readonly jarvisDir: string;
  readonly cwd: string;
  /** Fichiers écrits par l'agent dans cette discussion. */
  readonly writtenFiles: ReadonlySet<string>;
  readonly looksLikeSecret: (text: string) => boolean;
  readonly home?: string;
  readonly temp?: string;
  /** Faux : l'agence interdit les commandes hors du bac à sable (issue #79). */
  readonly hostCommands?: boolean;
  /**
   * Dossiers ouverts en écriture par l'utilisateur (Réglages › Application). Avec le dossier de
   * travail, le dossier personnel et le dossier temporaire, chacun s'ouvre avec tous ses
   * sous-dossiers, jamais ses parents.
   */
  readonly writableFolders?: readonly string[];
}

export type FloorVerdict =
  | { readonly kind: "none" }
  | { readonly kind: "deny"; readonly reason: string }
  | { readonly kind: "human"; readonly reason: string };

function pathsOf(input: unknown): string[] {
  if (typeof input !== "object" || input === null) return [];
  const record = input as Record<string, unknown>;
  return ["path", "file_path", "filePath"]
    .map((key) => record[key])
    .filter((value): value is string => typeof value === "string");
}

function commandOf(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const command = (input as Record<string, unknown>).command;
  return typeof command === "string" ? command : undefined;
}

function allText(input: unknown): string {
  try {
    return JSON.stringify(input) ?? "";
  } catch {
    return "";
  }
}

function within(path: string, root: string): boolean {
  const normalizedRoot = normalize(root).replace(new RegExp(`\\${sep}+$`), "");
  return path === normalizedRoot || path.startsWith(normalizedRoot + sep);
}

/** Les règles plancher d'un appel d'outil, qu'aucun mode ne lève. */
export function floorVerdict(
  toolName: string,
  input: unknown,
  context: FloorContext,
): FloorVerdict {
  const home = context.home ?? homedir();
  const temp = context.temp ?? tmpdir();
  const jarvisDir = normalize(context.jarvisDir);
  const jarvisMentions = [
    jarvisDir,
    jarvisDir.replace(home, "~"),
    ".config/Jarvis",
    "vault.json",
    "auth.json",
    "mcp-auth.json",
    "mcp-secrets.enc",
    "secret-grants.json",
    "jarvis-config.json",
    "auth-session.enc",
  ];

  const command = commandOf(input);
  if (command !== undefined) {
    const words = command.split(/[\s;&|()]+/);
    if (
      words.some((word) => word === "sudo" || word === "su" || word === "pkexec" || word === "doas")
    ) {
      return {
        kind: "deny",
        reason: mainT("approval.reason.elevation"),
      };
    }
    if (jarvisMentions.some((mention) => command.includes(mention))) {
      return {
        kind: "deny",
        reason: mainT("approval.reason.jarvisFiles"),
      };
    }
    if (EXECUTED_LATER.some((pattern) => command.split(/\s+/).some((word) => pattern.test(word)))) {
      return { kind: "human", reason: mainT("approval.reason.laterCommand") };
    }
    const program = command.trim().split(/\s+/)[0] ?? "";
    const target =
      program === "sh" || program === "bash" ? (command.trim().split(/\s+/)[1] ?? "") : program;
    if (target && (target.includes("/") || target.startsWith("."))) {
      const absolute = resolve(context.cwd, target);
      if (context.writtenFiles.has(absolute)) {
        return {
          kind: "human",
          reason: mainT("approval.reason.ownFile"),
        };
      }
    }
  }

  if (riskClass(toolName) === "write") {
    for (const raw of pathsOf(input)) {
      const absolute = normalize(
        isAbsolute(raw) ? raw : resolve(context.cwd, raw.replace(/^~(?=\/)/, home)),
      );
      if (within(absolute, jarvisDir)) {
        return {
          kind: "deny",
          reason: mainT("approval.reason.jarvisFiles"),
        };
      }
      const writable = [
        home,
        temp,
        context.cwd,
        ...(context.writableFolders ?? []).map((folder) => folder.replace(/^~(?=\/|$)/, home)),
      ];
      if (!writable.some((root) => isAbsolute(root) && within(absolute, root))) {
        return {
          kind: "deny",
          reason: mainT("approval.reason.outsideHome"),
        };
      }
      if (EXECUTED_LATER.some((pattern) => pattern.test(absolute))) {
        return {
          kind: "human",
          reason: mainT("approval.reason.laterFile"),
        };
      }
    }
  }

  if (toolName === "start_watch") {
    // A watch is saved and sent back to the model: never a secret, nor Jarvis's own files.
    if (allText(input).includes("{{secret:")) {
      return { kind: "deny", reason: mainT("approval.reason.watchSecret") };
    }
    if (
      pathsOf(input).some((raw) =>
        within(resolve(context.cwd, raw.replace(/^~(?=\/|$)/, home)), jarvisDir),
      )
    ) {
      return { kind: "deny", reason: mainT("approval.reason.jarvisFiles") };
    }
    const repair = repairRequest(input);
    if (repair) return repairVerdict(repair, context);
  }
  if (HUMAN_TOOLS.has(toolName)) {
    return { kind: "human", reason: mainT("approval.reason.scheduled") };
  }
  // Outside the sandbox (issue #79): refused when the agency turned it off; otherwise the user
  // approves each command (or that exact one for a watch, `watch-repairs.ts`).
  if (toolName === "host_command" && context.hostCommands === false) {
    return { kind: "deny", reason: mainT("hostCommand.disabled") };
  }
  if (toolName === "host_command") {
    return { kind: "human", reason: mainT("approval.reason.hostCommand") };
  }

  const kind = riskClass(toolName);
  // Leaves the computer: network tools and MCP servers. Other extension tools run here.
  const outbound = kind === "network" || toolName.startsWith("mcp__");
  if (outbound && context.looksLikeSecret(allText(input))) {
    return { kind: "human", reason: mainT("approval.reason.secretOut") };
  }
  return { kind: "none" };
}

/** A command approved in advance: refused whenever the user could not judge it from its text. */
function repairVerdict(repair: RepairRequest, context: FloorContext): FloorVerdict {
  if (repair.tool === "host_command" && context.hostCommands === false) {
    return { kind: "deny", reason: mainT("hostCommand.disabled") };
  }
  if (context.looksLikeSecret(repair.command)) {
    return { kind: "deny", reason: mainT("approval.reason.watchSecret") };
  }
  if (!commandWords(repair.command)) {
    return { kind: "deny", reason: mainT("approval.reason.repairUnclear") };
  }
  // The agent's own scripts are allowed here: their content is pinned when the user approves.
  const verdict = floorVerdict(
    "bash",
    { command: repair.command },
    { ...context, writtenFiles: new Set() },
  );
  if (verdict.kind !== "none") return { kind: "deny", reason: verdict.reason };
  return { kind: "human", reason: mainT("approval.reason.watchRepair") };
}

export type ApprovalDecision =
  | { readonly kind: "allow"; readonly by: "rule" | "mode" }
  | { readonly kind: "deny"; readonly reason: string }
  | { readonly kind: "ask"; readonly reason: string; readonly floor: boolean };

/** Ce que l'utilisateur a déjà accordé dans la discussion. */
export interface SessionApprovals {
  readonly tools: ReadonlySet<string>;
  readonly commands: ReadonlySet<string>;
}

/** La décision pour un appel, selon les règles plancher puis le mode. */
export function decide(options: {
  readonly toolName: string;
  readonly input: unknown;
  readonly mode: ApprovalMode;
  readonly config: Pick<ApprovalsConfig, "allowedTools" | "commandPrefixes">;
  readonly floor: FloorVerdict;
  readonly granted: SessionApprovals;
}): ApprovalDecision {
  const { toolName, input, mode, config, floor, granted } = options;
  if (floor.kind === "deny") return { kind: "deny", reason: floor.reason };
  const kind = riskClass(toolName);
  if (mode === "read-only" && (kind !== "read" || floor.kind === "human")) {
    return {
      kind: "deny",
      reason: mainT("approval.reason.readOnly"),
    };
  }
  if (floor.kind === "human") return { kind: "ask", reason: floor.reason, floor: true };
  if (kind === "read" || mode === "full") return { kind: "allow", by: "mode" };
  const command = commandOf(input);
  if (granted.tools.has(toolName)) return { kind: "allow", by: "rule" };
  if (command !== undefined && granted.commands.has(command.trim())) {
    return { kind: "allow", by: "rule" };
  }
  if (mode === "custom") {
    if (config.allowedTools.includes(toolName)) return { kind: "allow", by: "rule" };
    if (command !== undefined && commandAutoAllowed(command, config.commandPrefixes)) {
      return { kind: "allow", by: "rule" };
    }
  }
  // « auto » (relecteur, issue #54) demande à l'utilisateur tant que le relecteur n'existe pas.
  return { kind: "ask", reason: REASONS[kind](), floor: false };
}

const REASONS: Record<RiskClass, () => string> = {
  read: () => mainT("approval.class.read"),
  write: () => mainT("approval.class.write"),
  exec: () => mainT("approval.class.exec"),
  network: () => mainT("approval.class.network"),
  external: () => mainT("approval.class.external"),
};
