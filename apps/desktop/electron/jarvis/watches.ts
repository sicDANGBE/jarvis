/**
 * Watches ("veilles"): the agent follows a long job on its own.
 *
 * The agent creates a watch without asking, because a watch alone grants nothing: it only sends a
 * message to the discussion that created it, where every action still goes through the same mode,
 * floor rules, assistant limits and budget. It is bounded instead: it ends by itself, and a wake
 * can never push back the end of the period opened by the user's last message ("lease").
 * The user may attach one repair approved in advance (`watch-repairs.ts`): it ends with the watch.
 *
 * A wake names what happened but never quotes the watched file: its content is data the agent
 * reads with its own tools, not text to put in a user message.
 */
import { randomUUID } from "node:crypto";
import { open, readFile, rename, stat } from "node:fs/promises";

import {
  MAX_SESSION_WATCHES,
  MAX_WATCH_HOURS,
  MAX_WATCH_WAKES,
  WatchError,
  type WatchFile,
  type WatchInput,
  type WatchRepair,
  type WatchSummary,
} from "../../contracts/watches";
import { readJsonWithBackup, writeFileAtomicQueued } from "../persistence/atomic-file-write";
import { WatchRepairs, type PreparedRepair } from "./watch-repairs";

const HOUR_MS = 60 * 60 * 1000;
const FILE_VERSION = 1;
/** Most text read from a file in one check; the rest waits for the next one. */
const READ_CHUNK = 4 * 1024 * 1024;
/** How far back a new watch looks for a text that is already there. */
const LOOK_BACK = 1024 * 1024;
const MAX_FAILURES = 3;
export const WATCH_MESSAGE_PREFIX = "[Veille Jarvis]";

export interface WatchThreadRef {
  readonly workspaceId: string;
  readonly sessionId: string;
}

export interface WatchHost {
  sendToThread(ref: WatchThreadRef, text: string): Promise<void>;
  threadStatus(ref: WatchThreadRef): "idle" | "running" | "failed" | "missing";
  onEvent?(event: "started" | "woke" | "ended", watch: WatchSummary, detail: string): void;
}

export interface WatchTiming {
  readonly pollMs: number;
  /** Least time between two wakes of one watch; what happens meanwhile is grouped. */
  readonly gapMs: number;
}

const DEFAULT_TIMING: WatchTiming = { pollMs: 5000, gapMs: 30_000 };

interface FileState {
  readonly exists: boolean;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ino: number;
  /** Bytes already searched. */
  readonly offset: number;
  readonly activeAt: number;
  readonly quietReported: boolean;
}

interface WatchRecord extends Omit<WatchInput, "durationMs">, WatchThreadRef {
  readonly id: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly nextTickAt?: string;
  readonly fileState?: FileState;
  /** Start time of the process, so a reused pid is not taken for it. */
  readonly pidStart?: string;
  readonly wakes: number;
  readonly lastWakeAt?: string;
  /** What happened since the last wake. */
  readonly pending: readonly string[];
}

interface Lease {
  readonly sessionId: string;
  readonly until: string;
  readonly wakesLeft: number;
}

interface WatchesFile {
  readonly version: number;
  readonly watches: WatchRecord[];
  readonly leases: Lease[];
}

function decodeFile(value: unknown): WatchesFile {
  const record = value as Partial<WatchesFile> | null;
  if (
    record?.version !== FILE_VERSION ||
    !Array.isArray(record.watches) ||
    !Array.isArray(record.leases)
  ) {
    throw new Error("Invalid watches file.");
  }
  return { version: FILE_VERSION, watches: record.watches, leases: record.leases };
}

export class WatchService {
  private watches: WatchRecord[] = [];
  private leases: Lease[] = [];
  private readonly busySessions = new Set<string>();
  private readonly failures = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | undefined;
  private checking: Promise<void> | undefined;

  constructor(
    private readonly file: string,
    private readonly host: WatchHost,
    private readonly timing: WatchTiming = DEFAULT_TIMING,
    private readonly repairs: WatchRepairs = new WatchRepairs(),
  ) {
    repairs.onChange(() => this.notify());
  }

  /** Resumes the watches left by the previous run of Jarvis. */
  async start(): Promise<void> {
    const saved = await this.load();
    if (saved) {
      const now = Date.now();
      // A watch that ended while Jarvis was closed has nothing left to follow.
      this.watches = saved.watches.filter((watch) => Date.parse(watch.expiresAt) > now);
      this.leases = saved.leases;
      await this.changed();
    }
    this.timer = setInterval(() => {
      this.check().catch((error: unknown) => console.error("[watches] check failed", error));
    }, this.timing.pollMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  list(sessionId?: string): readonly WatchSummary[] {
    return this.watches
      .filter((watch) => sessionId === undefined || watch.sessionId === sessionId)
      .map((watch) => this.summarize(watch));
  }

  /**
   * Starts a watch for the discussion. `fromWake`: the agent was woken by a watch, the user has
   * not spoken since; the new watch then stays within the period already open.
   */
  async create(
    ref: WatchThreadRef,
    input: WatchInput,
    fromWake: boolean,
    repair?: PreparedRepair,
  ): Promise<{ readonly watch: WatchSummary; readonly alreadyThere: readonly string[] }> {
    const { durationMs, ...followed } = input;
    const fileState = input.file ? await observe(input.file.path, Date.now()) : undefined;
    const alreadyThere = input.file?.contains?.length
      ? await textsAtEnd(input.file.path, input.file.contains)
      : [];
    const pidStart = input.pid === undefined ? undefined : await processStart(input.pid);
    if (input.pid !== undefined && pidStart === undefined) {
      throw new WatchError(`Process ${input.pid} is not running: check how the job ended.`);
    }
    // From here on nothing waits: limits and lease are read and written together.
    if (this.list(ref.sessionId).length >= MAX_SESSION_WATCHES) {
      throw new WatchError(
        `At most ${MAX_SESSION_WATCHES} watches per discussion; stop one first.`,
      );
    }
    const now = Date.now();
    const lease = fromWake
      ? this.leases.find((entry) => entry.sessionId === ref.sessionId)
      : {
          sessionId: ref.sessionId,
          until: iso(now + MAX_WATCH_HOURS * HOUR_MS),
          wakesLeft: MAX_WATCH_WAKES,
        };
    if (!lease || lease.wakesLeft <= 0 || Date.parse(lease.until) <= now) {
      throw new WatchError(
        "Watching on your own has reached its limit, or the user stopped it. Report to the user and wait for their answer.",
      );
    }
    const watch: WatchRecord = {
      ...followed,
      ...ref,
      id: randomUUID(),
      createdAt: iso(now),
      expiresAt: iso(Math.min(now + durationMs, Date.parse(lease.until))),
      ...(input.everyMs ? { nextTickAt: iso(now + input.everyMs) } : {}),
      ...(fileState ? { fileState } : {}),
      ...(pidStart ? { pidStart } : {}),
      wakes: 0,
      pending: [],
    };
    this.watches.push(watch);
    if (repair) this.repairs.grant(watch.id, ref.sessionId, repair);
    this.setLease(lease);
    await this.changed();
    this.host.onEvent?.("started", this.summarize(watch), watch.title);
    return { watch: this.summarize(watch), alreadyThere };
  }

  /** Is this action the repair the user approved in advance for a watch still running? */
  useRepair(sessionId: string, tool: string, command: string, cwd: string): Promise<boolean> {
    return this.repairs.use(sessionId, tool, command, cwd, (id) =>
      this.watches.some((watch) => watch.id === id && Date.parse(watch.expiresAt) > Date.now()),
    );
  }

  /** The agent stops a watch of its own discussion. */
  async remove(sessionId: string, id: string): Promise<boolean> {
    const watch = this.watches.find((entry) => entry.id === id && entry.sessionId === sessionId);
    if (!watch) return false;
    this.end(watch, "agent");
    await this.changed();
    return true;
  }

  /** The user stops a watch: the agent cannot start another one until the user writes again. */
  async stopByUser(id: string): Promise<void> {
    const watch = this.watches.find((entry) => entry.id === id);
    if (!watch) return;
    this.end(watch, "user");
    this.leases = this.leases.filter((entry) => entry.sessionId !== watch.sessionId);
    await this.changed();
  }

  /** One round: looks at everything watched, then wakes the idle discussions concerned. */
  check(): Promise<void> {
    this.checking ??= this.checkAll().finally(() => {
      this.checking = undefined;
    });
    return this.checking;
  }

  private async checkAll(): Promise<void> {
    let dirty = false;
    for (const { id } of [...this.watches]) {
      const before = this.watches.find((entry) => entry.id === id);
      if (!before) continue;
      const after = await look(before, Date.now());
      // Stopped while it was being looked at.
      if (after !== before && this.replace(after)) dirty = true;
    }
    for (const watch of [...this.watches]) {
      if (this.wakeIfDue(watch, Date.now())) dirty = true;
    }
    if (dirty) await this.changed();
  }

  private wakeIfDue(watch: WatchRecord, now: number): boolean {
    const expired = Date.parse(watch.expiresAt) <= now;
    const repair = this.repairs.of(watch.id);
    // Nothing left to follow; with a repair, the agent still has to get the job going again.
    const exhausted = !watch.everyMs && !watch.file && watch.pid === undefined && !repair;
    if (!expired && watch.pending.length === 0) return false;
    const status = this.host.threadStatus(watch);
    if (status === "missing") {
      // Archived or deleted: nobody to wake. It may come back until the watch ends.
      if (expired) this.end(watch, "expired");
      return expired;
    }
    if (status === "running" || this.busySessions.has(watch.sessionId)) return false;
    const lastWake = watch.lastWakeAt ? Date.parse(watch.lastWakeAt) : 0;
    if (!expired && now - lastWake < this.timing.gapMs) return false;

    const lease = this.leases.find((entry) => entry.sessionId === watch.sessionId);
    const wakesLeft = Math.max(0, (lease?.wakesLeft ?? 0) - 1);
    if (lease) this.setLease({ ...lease, wakesLeft });
    const last = expired || exhausted || wakesLeft === 0;
    const woken: WatchRecord = {
      ...watch,
      wakes: watch.wakes + 1,
      lastWakeAt: iso(now),
      pending: [],
    };
    const text = watchMessage(watch, { expired, last, ...(repair && !last ? { repair } : {}) });
    this.replace(woken);
    this.host.onEvent?.("woke", this.summarize(woken), watch.pending.join(" ; "));
    if (expired || exhausted) this.end(woken, expired ? "expired" : "done");
    if (wakesLeft === 0) {
      for (const other of this.watches.filter((entry) => entry.sessionId === watch.sessionId)) {
        this.end(other, "limit");
      }
    }
    this.deliver(woken, text);
    return true;
  }

  /** Not awaited by the round: sending lasts as long as the agent's turn. */
  private deliver(watch: WatchRecord, text: string): void {
    this.busySessions.add(watch.sessionId);
    this.host
      .sendToThread({ workspaceId: watch.workspaceId, sessionId: watch.sessionId }, text)
      .then(
        () => {
          this.failures.delete(watch.id);
        },
        async (error: unknown) => {
          console.error("[watches] wake failed", error);
          const failures = (this.failures.get(watch.id) ?? 0) + 1;
          this.failures.set(watch.id, failures);
          const current = this.watches.find((entry) => entry.id === watch.id);
          if (current && failures >= MAX_FAILURES) {
            this.end(current, "failed");
            await this.changed();
          }
        },
      )
      .finally(() => this.busySessions.delete(watch.sessionId))
      .catch((error: unknown) => console.error("[watches] save failed", error));
  }

  private replace(next: WatchRecord): boolean {
    const index = this.watches.findIndex((entry) => entry.id === next.id);
    if (index < 0) return false;
    this.watches[index] = next;
    return true;
  }

  private setLease(lease: Lease): void {
    this.leases = [
      ...this.leases.filter(
        (entry) => entry.sessionId !== lease.sessionId && Date.parse(entry.until) > Date.now(),
      ),
      lease,
    ];
  }

  private end(
    watch: WatchRecord,
    why: "agent" | "user" | "expired" | "done" | "limit" | "failed",
  ): void {
    this.watches = this.watches.filter((entry) => entry.id !== watch.id);
    this.failures.delete(watch.id);
    this.host.onEvent?.("ended", this.summarize(watch), why);
    this.repairs.withdraw(watch.id);
  }

  /** An unreadable file is set aside: watches are temporary, and new ones must still be saved. */
  private async load(): Promise<WatchesFile | undefined> {
    try {
      const loaded = await readJsonWithBackup(this.file);
      if (loaded.corrupted && !loaded.recovered) throw new Error("Unreadable watches file.");
      return loaded.value === undefined ? undefined : decodeFile(loaded.value);
    } catch (error) {
      console.error("[watches] saved watches ignored", error);
      for (const file of [this.file, `${this.file}.bak`]) {
        await rename(file, `${file}.invalid`).catch(() => undefined);
      }
      return undefined;
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private summarize(watch: WatchRecord): WatchSummary {
    const repair = this.repairs.of(watch.id);
    return {
      id: watch.id,
      title: watch.title,
      sessionId: watch.sessionId,
      expiresAt: watch.expiresAt,
      wakes: watch.wakes,
      ...(watch.lastWakeAt ? { lastWakeAt: watch.lastWakeAt } : {}),
      ...(repair ? { repair } : {}),
    };
  }

  private changed(): Promise<void> {
    this.notify();
    const snapshot: WatchesFile = {
      version: FILE_VERSION,
      watches: this.watches,
      leases: this.leases,
    };
    return writeFileAtomicQueued(this.file, `${JSON.stringify(snapshot, null, 2)}\n`, decodeFile);
  }
}

function iso(time: number): string {
  return new Date(time).toISOString();
}

/** The watch after one look at what it follows; the same object when nothing moved. */
async function look(watch: WatchRecord, now: number): Promise<WatchRecord> {
  const happened: string[] = [];
  let next = watch;
  if (watch.everyMs && watch.nextTickAt && Date.parse(watch.nextTickAt) <= now) {
    happened.push("Point régulier.");
    next = { ...next, nextTickAt: iso(now + watch.everyMs) };
  }
  if (watch.file && watch.fileState) {
    const seen = await lookAtFile(watch.file, watch.fileState, now);
    happened.push(...seen.happened);
    if (seen.state !== watch.fileState) next = { ...next, fileState: seen.state };
  }
  if (watch.pid !== undefined && (await processStart(watch.pid)) !== watch.pidStart) {
    happened.push(`Le processus ${watch.pid} est terminé.`);
    const { pid: _pid, pidStart: _pidStart, ...rest } = next;
    next = rest;
  }
  const fresh = happened.filter((line) => !next.pending.includes(line));
  return fresh.length > 0 ? { ...next, pending: [...next.pending, ...fresh] } : next;
}

async function observe(path: string, now: number): Promise<FileState> {
  const info = await stat(path).catch(() => undefined);
  return {
    exists: info !== undefined,
    size: info?.size ?? 0,
    mtimeMs: info?.mtimeMs ?? 0,
    ino: info?.ino ?? 0,
    offset: info?.size ?? 0,
    activeAt: now,
    quietReported: false,
  };
}

async function lookAtFile(
  file: WatchFile,
  before: FileState,
  now: number,
): Promise<{ readonly state: FileState; readonly happened: readonly string[] }> {
  const current = await observe(file.path, now);
  const moved =
    current.exists !== before.exists ||
    current.size !== before.size ||
    current.mtimeMs !== before.mtimeMs ||
    current.ino !== before.ino;
  // Shortened or replaced (log rotation): it is read again from the start.
  const restarted = current.size < before.offset || current.ino !== before.ino;
  const from = restarted ? 0 : before.offset;
  const happened: string[] = [];
  if (file.onChange && moved) {
    happened.push(
      current.exists === before.exists
        ? `« ${file.path} » a changé.`
        : current.exists
          ? `« ${file.path} » est apparu.`
          : `« ${file.path} » a disparu.`,
    );
  }
  let offset = current.size;
  if (file.contains?.length && current.size > from) {
    const found = await searchNew(file.path, from, file.contains).catch(() => undefined);
    offset = found?.offset ?? from;
    for (const text of found?.texts ?? []) {
      happened.push(`Le texte « ${text} » est apparu dans « ${file.path} ».`);
    }
  }
  const activeAt = moved ? now : before.activeAt;
  const quiet = file.quietMs !== undefined && now - activeAt >= file.quietMs;
  const quietReported = moved ? false : before.quietReported || quiet;
  if (quiet && !before.quietReported) {
    happened.push(
      `« ${file.path} » n'a pas bougé depuis ${Math.round((now - activeAt) / 60_000)} min.`,
    );
  }
  if (!moved && offset === before.offset && quietReported === before.quietReported) {
    return { state: before, happened };
  }
  return { state: { ...current, offset, activeAt, quietReported }, happened };
}

/** Searches what was added after `from`, texts cut by the previous read included. */
async function searchNew(
  path: string,
  from: number,
  texts: readonly string[],
): Promise<{ readonly offset: number; readonly texts: readonly string[] }> {
  const overlap = Math.max(...texts.map((text) => Buffer.byteLength(text))) + 4;
  const start = Math.max(0, from - overlap);
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(from - start + READ_CHUNK);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const offset = Math.max(from, start + bytesRead);
    // What was already searched, without a character that was still incomplete.
    const known = lower(buffer.subarray(0, from - start)).replace(/\uFFFD+$/, "").length;
    const content = lower(buffer.subarray(0, bytesRead));
    return {
      offset,
      texts: texts.filter((text) => {
        const wanted = text.toLowerCase();
        const at = content.lastIndexOf(wanted);
        return at >= 0 && at + wanted.length > known;
      }),
    };
  } finally {
    await handle.close();
  }
}

async function textsAtEnd(path: string, texts: readonly string[]): Promise<readonly string[]> {
  const info = await stat(path).catch(() => undefined);
  if (!info) return [];
  if (!info.isFile()) throw new WatchError("contains needs a file, not a folder.");
  return (await searchNew(path, Math.max(0, info.size - LOOK_BACK), texts)).texts;
}

function lower(bytes: Buffer): string {
  return bytes.toString("utf8").toLowerCase();
}

/** Identity of a running process, or undefined when it has ended. */
async function processStart(pid: number): Promise<string | undefined> {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") return undefined;
  }
  if (process.platform !== "linux") return "running";
  const line = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => undefined);
  if (!line) return undefined;
  // After the name in parentheses: state is the first field, start time the twentieth.
  const fields = line.slice(line.lastIndexOf(")") + 2).split(" ");
  return fields[0] === "Z" ? undefined : fields[19];
}

/** Read by the model and shown in the discussion, in French like the missions' messages. */
export function watchMessage(
  watch: Pick<WatchRecord, "id" | "title" | "instruction" | "pending">,
  state: { readonly expired: boolean; readonly last: boolean; readonly repair?: WatchRepair },
): string {
  const lines = [
    `${WATCH_MESSAGE_PREFIX} ${watch.title}`,
    "",
    ...watch.pending,
    ...(state.expired ? ["La durée prévue de la veille est écoulée."] : []),
    "",
    `Consigne : ${watch.instruction}`,
    "",
    ...(state.repair && state.repair.usesLeft > 0
      ? [
          `Réparation accordée d'avance (${state.repair.outsideSandbox ? "host_command" : "bash"}, encore ${state.repair.usesLeft} fois), à lancer telle quelle si elle est utile : ${state.repair.command}`,
          "",
        ]
      : []),
    state.last
      ? "C'est le dernier réveil de cette veille : fais le point pour l'utilisateur et dis-lui ce qui reste à faire."
      : `Message automatique : l'utilisateur n'est peut-être pas devant l'écran. Vérifie l'état réel, agis si la consigne le demande, puis réponds en quelques lignes. Si le travail est fini, arrête la veille (stop_watch, watch_id ${watch.id}).`,
  ];
  return lines.join("\n");
}
