/**
 * Journal d'audit des actions du harness (issue #31, décision D12).
 *
 * - Désactivé par défaut : seule la configuration de l'agence l'active (`audit.enabled`).
 * - Un fichier JSONL par jour, en ajout seul, `<userData>/audit/AAAA-MM-JJ.jsonl`, droits 0600.
 * - Chaînage SHA-256 : chaque ligne porte l'empreinte de la précédente et la sienne ; la première
 *   ligne d'un fichier (« anchor ») reprend l'empreinte finale du fichier précédent. Une ligne
 *   modifiée, supprimée ou insérée casse la chaîne ; la vérification au démarrage et à la
 *   consultation la signale à l'utilisateur et la journalise.
 * - Sans contenu par défaut : seules la forme des actions (outil, cible réduite, taille) est
 *   gardée. Avec `content: "redacted"`, les arguments passent par le masquage du coffre, les clés
 *   sensibles sont masquées et les chaînes tronquées. Les sorties ne sont jamais conservées.
 * - Rétention de 14 jours par défaut (1 à 365) ; la purge supprime des fichiers entiers et est
 *   elle-même journalisée.
 * - Échec d'écriture : `best-effort` prévient l'utilisateur et laisse faire ; `fail-closed` fait
 *   refuser les actions conséquentes tant que le journal est indisponible (`assertWritable`).
 *
 * Limite : sans envoi vers un serveur, le chaînage détecte une modification mais pas la réécriture
 * complète du journal par quelqu'un qui a accès au compte de l'utilisateur.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";

import type {
  AuditConfig,
  AuditEvent,
  AuditEventInput,
  AuditIntegrity,
  AuditQuery,
} from "../../contracts/audit";

export const DEFAULT_AUDIT_CONFIG: AuditConfig = {
  enabled: false,
  content: "none",
  retentionDays: 14,
  onWriteFailure: "best-effort",
};

const FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const GENESIS = "0".repeat(64);
const DAY_MS = 24 * 60 * 60 * 1000;
const SENSITIVE_KEY = /token|secret|passw|authorization|cookie|api[-_]?key|credential|session/i;
const MAX_STRING = 200;

type StoredLine = AuditEvent & { readonly prev: string; readonly hash: string };

function digest(prev: string, body: Omit<StoredLine, "hash">): string {
  return createHash("sha256").update(prev).update(JSON.stringify(body)).digest("hex");
}

function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export class AuditLog {
  private lastHash = GENESIS;
  private currentDay: string | undefined;
  private failed = false;
  private integrity: AuditIntegrity = { ok: true, checkedAt: new Date(0).toISOString() };

  constructor(
    private readonly options: {
      readonly directory: string;
      readonly config: AuditConfig;
      /** Masquage du coffre, pour le mode avec contenu. */
      readonly redact?: (text: string) => string;
      /** Prévient l'utilisateur : écriture impossible, chaîne rompue. */
      readonly onProblem?: (problem: "write-failed" | "chain-broken", detail: string) => void;
      readonly now?: () => Date;
      /** Écriture d'une ligne ; remplaçable pour simuler un disque plein dans les tests. */
      readonly appendLine?: (path: string, line: string) => void;
    },
  ) {}

  get enabled(): boolean {
    return this.options.config.enabled;
  }

  get writeFailed(): boolean {
    return this.failed;
  }

  get config(): AuditConfig {
    return this.options.config;
  }

  /** Démarre : vérifie la chaîne, purge, puis journalise le démarrage. */
  start(): void {
    if (!this.enabled) return;
    mkdirSync(this.options.directory, { recursive: true, mode: 0o700 });
    this.verify();
    this.purge();
    this.record({ type: "audit-started", detail: `retention ${this.config.retentionDays}d` });
  }

  stop(): void {
    if (this.enabled) this.record({ type: "audit-stopped" });
  }

  /**
   * En `fail-closed`, refuse une action conséquente tant que le journal ne peut pas écrire.
   * En `best-effort`, ne bloque jamais.
   */
  assertWritable(): void {
    if (this.enabled && this.failed && this.config.onWriteFailure === "fail-closed") {
      throw new Error("Journal d'audit indisponible : action refusée (fail-closed).");
    }
  }

  /** Ajoute un événement. Rend false si l'écriture a échoué. */
  record(input: AuditEventInput): boolean {
    if (!this.enabled) return true;
    const now = this.now();
    const day = localDay(now);
    try {
      if (day !== this.currentDay) this.openDay(day, now);
      this.append(day, { ...this.sanitize(input), id: randomUUID(), at: now.toISOString() });
      this.failed = false;
      return true;
    } catch (error) {
      this.failed = true;
      this.options.onProblem?.("write-failed", String(error));
      return false;
    }
  }

  /** Vérifie toute la chaîne, fichier par fichier, dans l'ordre. */
  verify(): AuditIntegrity {
    let expectedPrev = GENESIS;
    let lastLine = GENESIS;
    let broken: string | undefined;
    for (const day of this.days()) {
      const lines = this.readDay(day);
      lines.forEach((line, index) => {
        lastLine = line.hash;
        if (broken) return;
        const { hash, ...body } = line;
        const where = `${day}.jsonl:${index + 1}`;
        if (line.prev !== expectedPrev) broken = `${where} (chaînage rompu)`;
        else if (digest(line.prev, body) !== hash) broken = `${where} (ligne modifiée)`;
        expectedPrev = hash;
      });
    }
    const checkedAt = this.now().toISOString();
    const wasOk = this.integrity.ok;
    this.integrity = broken ? { ok: false, brokenAt: broken, checkedAt } : { ok: true, checkedAt };
    if (broken && wasOk) this.options.onProblem?.("chain-broken", broken);
    // La suite se chaîne sur la dernière ligne écrite ; la rupture reste visible et journalisée.
    this.lastHash = lastLine;
    return this.integrity;
  }

  integrityState(): AuditIntegrity {
    return this.integrity;
  }

  /** Supprime les fichiers plus vieux que la rétention et journalise la purge. */
  purge(): string[] {
    if (!this.enabled) return [];
    const limit = this.now().getTime() - this.config.retentionDays * DAY_MS;
    const removed = this.days().filter((day) => new Date(`${day}T23:59:59`).getTime() < limit);
    for (const day of removed) unlinkSync(this.pathOf(day));
    if (removed.length > 0) {
      this.record({ type: "audit-purged", detail: removed.join(", ") });
    }
    return removed;
  }

  /** Les événements d'une période, filtrés, du plus récent au plus ancien. */
  query(query: AuditQuery = {}): AuditEvent[] {
    if (!this.enabled) return [];
    const from = query.from ? Date.parse(query.from) : Number.NEGATIVE_INFINITY;
    const to = query.to ? Date.parse(query.to) : Number.POSITIVE_INFINITY;
    const events: AuditEvent[] = [];
    for (const day of this.days()) {
      for (const line of this.readDay(day)) {
        const { prev: _prev, hash: _hash, ...event } = line;
        const at = Date.parse(event.at);
        if (at < from || at > to) continue;
        if (query.sessionId && event.sessionId !== query.sessionId) continue;
        if (query.tool && event.tool !== query.tool) continue;
        if (query.decision && event.decision !== query.decision) continue;
        if (query.decidedBy && event.decidedBy !== query.decidedBy) continue;
        if (query.type && event.type !== query.type) continue;
        events.push(event);
      }
    }
    events.reverse();
    return query.limit ? events.slice(0, query.limit) : events;
  }

  /** Export d'une période, avec l'ancre d'intégrité (empreinte de la dernière ligne). */
  export(query: AuditQuery, format: "jsonl" | "csv"): string {
    const events = this.query(query).reverse();
    const anchor = this.lastHash;
    if (format === "jsonl") {
      return [
        JSON.stringify({ type: "export", anchor, integrity: this.integrity }),
        ...events.map((event) => JSON.stringify(event)),
      ].join("\n");
    }
    const columns = [
      "at",
      "type",
      "sessionId",
      "workspace",
      "tool",
      "target",
      "step",
      "decision",
      "decidedBy",
      "durationMs",
      "success",
      "detail",
    ] as const;
    const cell = (value: unknown) => {
      const text = value === undefined ? "" : String(value);
      return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    return [
      `# anchor ${anchor}`,
      columns.join(","),
      ...events.map((event) => columns.map((column) => cell(event[column])).join(",")),
    ].join("\n");
  }

  private openDay(day: string, now: Date): void {
    this.currentDay = day;
    if (existsSync(this.pathOf(day))) return;
    this.append(day, {
      type: "anchor",
      id: randomUUID(),
      at: now.toISOString(),
      detail: `previous ${this.lastHash}`,
    });
  }

  private append(day: string, event: AuditEvent): void {
    const body = { ...event, prev: this.lastHash };
    const hash = digest(this.lastHash, body);
    const path = this.pathOf(day);
    const line = `${JSON.stringify({ ...body, hash })}\n`;
    if (this.options.appendLine) this.options.appendLine(path, line);
    else {
      appendFileSync(path, line, { mode: 0o600 });
      chmodSync(path, 0o600);
    }
    this.lastHash = hash;
  }

  private sanitize(input: AuditEventInput): Omit<AuditEvent, "id" | "at"> {
    const { args, ...rest } = input;
    if (this.config.content !== "redacted" || args === undefined) return rest;
    return { ...rest, args: this.redactValue(args) };
  }

  private redactValue(value: unknown, key = ""): unknown {
    if (SENSITIVE_KEY.test(key)) return "[masqué]";
    if (typeof value === "string") {
      const masked = this.options.redact ? this.options.redact(value) : value;
      return masked.length > MAX_STRING ? `${masked.slice(0, MAX_STRING)}…` : masked;
    }
    if (Array.isArray(value)) return value.slice(0, 20).map((item) => this.redactValue(item));
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([name, inner]) => [name, this.redactValue(inner, name)]),
      );
    }
    return value;
  }

  private days(): string[] {
    if (!existsSync(this.options.directory)) return [];
    return readdirSync(this.options.directory)
      .map((name) => FILE_PATTERN.exec(name)?.[1])
      .filter((day): day is string => day !== undefined)
      .sort();
  }

  private readDay(day: string): StoredLine[] {
    return readFileSync(this.pathOf(day), "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => {
        try {
          return JSON.parse(line) as StoredLine;
        } catch {
          return { type: "unreadable", id: "", at: "", prev: "", hash: "" } as StoredLine;
        }
      });
  }

  private pathOf(day: string): string {
    return join(this.options.directory, `${day}.jsonl`);
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }
}

/** La cible d'un appel d'outil sans son contenu : chemin, programme lancé, hôte. */
export function toolTarget(toolName: string, input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const record = input as Record<string, unknown>;
  const path = record.path ?? record.file_path ?? record.filePath;
  if (typeof path === "string") return path.slice(0, 300);
  const command = record.command;
  if (typeof command === "string") {
    // Le programme seul, sans ses arguments (qui peuvent contenir des données).
    return command.trim().split(/\s+/)[0]?.slice(0, 100);
  }
  const url = record.url;
  if (typeof url === "string") {
    try {
      return new URL(url).host;
    } catch {
      return undefined;
    }
  }
  return toolName.startsWith("mcp__") ? toolName.split("__")[1] : undefined;
}
