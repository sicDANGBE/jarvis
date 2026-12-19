/**
 * Suite bureautique embarquée (issue #81, décision D24) : les éditeurs ONLYOFFICE (texte, classeur,
 * présentation) fonctionnent hors ligne, sans serveur de documents.
 *
 * - Les éditeurs et le convertisseur x2t (AGPL-3.0, versions épinglées, `scripts/fetch-onlyoffice.mjs`)
 *   sont servis tels quels par le schéma local `jarvis-office://` dans une session à part. Leurs
 *   éventuelles requêtes http ou https passent par la passerelle réseau, qui les signale.
 * - Une page hôte de Jarvis (`office-host-page.ts`) convertit le fichier avec x2t, ouvre l'éditeur et
 *   exécute les commandes du process main (lire, modifier par l'API de construction, enregistrer).
 * - Le document est un fichier du dossier de la discussion : chaque modification (de l'utilisateur
 *   ou de l'agent) est enregistrée dans ce fichier, au même format ; les exports s'écrivent à côté.
 */
import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { basename, extname, join, normalize, resolve, sep } from "node:path";

import { WebContentsView, nativeTheme, session as electronSession } from "electron";
import type { BrowserWindow } from "electron";

import type { BrowserBounds } from "../../contracts/browser";
import type {
  OfficeDocumentKind,
  OfficeEditorState,
  OfficeExportFormat,
} from "../../contracts/office-editor";
import { NativeViewPlacement } from "./native-view-placement";
import { OFFICE_HOST_PAGE, OFFICE_X2T_PREFIX, officeHostPage } from "./office-host-page";
import {
  OFFICE_SCHEME,
  OOXML_OF,
  OfficeEditorError,
  exportFormats,
  officeExportPath,
  officeExtension,
  officeKind,
} from "./office-paths";

const PARTITION = "jarvis-office";
const START_TIMEOUT_MS = 60_000;
const COMMAND_TIMEOUT_MS = 60_000;
const AUTOSAVE_DELAY_MS = 1_500;
const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
/** What the agent reads back at most, in characters. */
export const MAX_READ_CHARS = 60_000;

export interface OfficeEditorDeps {
  /** `vendor/onlyoffice` (or the AppImage's copy); undefined when not shipped. */
  readonly root: string | undefined;
  /** The empty documents new files start from. */
  readonly templates: string;
  readonly preload: string;
  readonly locale: () => "fr" | "en";
  readonly userName: () => string;
  readonly onState: (state: OfficeEditorState) => void;
}

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: NodeJS.Timeout;
}

export class OfficeEditor {
  private view: WebContentsView | undefined;
  private readonly placement = new NativeViewPlacement();
  private current: OfficeEditorState;
  private loaded = false;
  private loadWaiters: (() => void)[] = [];
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private writes: Promise<void> = Promise.resolve();
  private autosave: NodeJS.Timeout | undefined;
  /** Saves run one after the other. */
  private saving: Promise<void> | undefined;

  constructor(private readonly deps: OfficeEditorDeps) {
    this.current = { available: this.available(), path: null, kind: null, status: "idle" };
  }

  available(): boolean {
    const root = this.deps.root;
    return (
      root !== undefined &&
      existsSync(join(root, "editor", "web-apps", "apps", "api", "documents", "api.js")) &&
      existsSync(join(root, "x2t", "x2t.wasm"))
    );
  }

  state(): OfficeEditorState {
    return this.current;
  }

  setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void {
    this.placement.setBounds(window, bounds);
  }

  /** Opens a document (created empty when the file does not exist yet). */
  async open(path: string): Promise<OfficeEditorState> {
    if (!this.available()) {
      throw new OfficeEditorError("The office suite is not installed with this build of Jarvis.");
    }
    const ext = officeExtension(path);
    const kind = officeKind(path);
    if (!ext || !kind) throw new OfficeEditorError(`Not an office document: ${path}`);
    // The previous document's last edits reach its file first (a failure is already shown).
    await this.flush().catch(() => undefined);
    let bytes: Buffer;
    let openAs = ext;
    const created = !existsSync(path);
    if (created) {
      openAs = OOXML_OF[ext]!;
      bytes = await readFile(join(this.deps.templates, `empty.${openAs}`));
    } else {
      bytes = await readFile(path);
      if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new OfficeEditorError("Document too large.");
    }
    this.update({ path, kind, status: "loading" });
    this.ensureView();
    try {
      await this.whenLoaded();
      await this.command(
        "open",
        {
          bytes: new Uint8Array(bytes),
          ext: openAs,
          title: basename(path),
          lang: this.deps.locale(),
          user: this.deps.userName(),
          theme: nativeTheme.shouldUseDarkColors ? "theme-dark" : "theme-light",
        },
        START_TIMEOUT_MS,
      );
    } catch (error) {
      this.update({ status: "error", error: message(error) });
      throw error;
    }
    this.update({ status: "ready" });
    // A new document exists on disk from the start, in the format its name asks for.
    if (created) await this.save();
    return this.current;
  }

  /** The open document's content, as JSON the agent can read. */
  async read(): Promise<string> {
    this.requireOpen();
    const text = String(await this.command("read", {}));
    return text.length > MAX_READ_CHARS
      ? `${text.slice(0, MAX_READ_CHARS)}… [truncated, ${text.length} characters]`
      : text;
  }

  /** Runs a script of the editors' builder API on the open document, then saves it. */
  async run(code: string): Promise<string> {
    this.requireOpen();
    if (!code.trim()) throw new OfficeEditorError("code is required.");
    const result = String(await this.command("run", { code }));
    await this.save();
    return result;
  }

  /** Writes the open document to its own file, in its own format. */
  save(): Promise<void> {
    if (this.autosave) clearTimeout(this.autosave);
    this.autosave = undefined;
    const next = (this.saving ?? Promise.resolve()).then(() => this.saveNow());
    this.saving = next.catch(() => undefined);
    return next;
  }

  /** Writes the open document as `format` next to it (or to itself for its own format). */
  async export(format: OfficeExportFormat): Promise<string> {
    const { path, kind } = this.requireOpen();
    if (!exportFormats(kind).includes(format)) {
      throw new OfficeEditorError(
        `A ${kindName(kind)} can be written as ${exportFormats(kind).join(", ")}.`,
      );
    }
    if (format === officeExtension(path)) {
      await this.save();
      return path;
    }
    const bytes = await this.command("save", { format });
    const target = officeExportPath(path, format);
    await this.writeBytes(target, toBuffer(bytes));
    return target;
  }

  /** Waits for a pending autosave, so the file on disk is up to date. */
  async flush(): Promise<void> {
    if (this.autosave) await this.save();
    else if (this.saving) await this.saving;
  }

  destroy(): void {
    if (this.autosave) clearTimeout(this.autosave);
    const view = this.view;
    this.view = undefined;
    this.placement.attach(undefined);
    this.failPending(new OfficeEditorError("The office editor was closed."));
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }

  private requireOpen(): { path: string; kind: OfficeDocumentKind } {
    const { path, kind, status } = this.current;
    if (!path || !kind || status === "loading" || status === "idle" || !this.view) {
      throw new OfficeEditorError(
        "No document is open in the office suite: use office_open first.",
      );
    }
    return { path, kind };
  }

  private async saveNow(): Promise<void> {
    const { path } = this.requireOpen();
    const format = officeExtension(path) as OfficeExportFormat;
    this.update({ status: "saving" });
    try {
      const bytes = await this.command("save", { format });
      await this.writeBytes(path, toBuffer(bytes));
      this.update({ status: "saved" });
    } catch (error) {
      this.update({ status: "error", error: message(error) });
      throw error;
    }
  }

  private scheduleSave(): void {
    if (!this.current.path || this.current.status === "loading") return;
    if (this.autosave) clearTimeout(this.autosave);
    this.autosave = setTimeout(() => {
      this.autosave = undefined;
      this.save().catch(() => undefined);
    }, AUTOSAVE_DELAY_MS);
  }

  private command(type: string, payload: Record<string, unknown>, timeout = COMMAND_TIMEOUT_MS) {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed()) {
      return Promise.reject(new OfficeEditorError("The office editor is not running."));
    }
    const id = this.nextId++;
    return new Promise<unknown>((resolveCommand, rejectCommand) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectCommand(new OfficeEditorError(`The office editor did not answer (${type}).`));
      }, timeout);
      this.pending.set(id, { resolve: resolveCommand, reject: rejectCommand, timer });
      contents.send("jarvis:office-command", { id, type, ...payload });
    });
  }

  private reply(raw: unknown): void {
    if (typeof raw !== "object" || raw === null) return;
    const { id, ok, value } = raw as { id?: unknown; ok?: unknown; value?: unknown };
    if (typeof id !== "number") return;
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (ok === true) pending.resolve(value);
    else pending.reject(new OfficeEditorError(typeof value === "string" ? value : "Failed."));
  }

  private event(raw: unknown): void {
    if (typeof raw !== "object" || raw === null) return;
    const { name, payload } = raw as { name?: unknown; payload?: unknown };
    switch (name) {
      case "loaded": {
        this.loaded = true;
        const waiters = this.loadWaiters;
        this.loadWaiters = [];
        for (const waiter of waiters) waiter();
        return;
      }
      case "changed":
        this.scheduleSave();
        return;
      case "pdf": {
        // The user printed or downloaded the document as PDF from the editor.
        const path = this.current.path;
        if (!path || !(payload instanceof Uint8Array)) return;
        void this.writeBytes(officeExportPath(path, "pdf"), Buffer.from(payload)).catch(
          (error: unknown) => this.update({ status: "error", error: message(error) }),
        );
        return;
      }
      case "error":
        if (typeof payload === "string") this.update({ status: "error", error: payload });
        return;
      default:
        return;
    }
  }

  private whenLoaded(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    return new Promise<void>((resolveLoad, rejectLoad) => {
      const timer = setTimeout(() => {
        this.loadWaiters = this.loadWaiters.filter((waiter) => waiter !== done);
        rejectLoad(new OfficeEditorError("The office editor did not start."));
      }, START_TIMEOUT_MS);
      const done = () => {
        clearTimeout(timer);
        resolveLoad();
      };
      this.loadWaiters.push(done);
    });
  }

  private update(patch: Partial<OfficeEditorState>): void {
    const next: OfficeEditorState = { ...this.current, ...patch, available: this.available() };
    if (patch.status !== "error" && next.error !== undefined) {
      const { error: _error, ...rest } = next;
      this.current = rest;
    } else {
      this.current = next;
    }
    this.deps.onState(this.current);
  }

  private failPending(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  /** Writes one file at a time, through a temporary file, so a document is never half written. */
  private writeBytes(path: string, bytes: Buffer): Promise<void> {
    if (bytes.byteLength === 0) {
      return Promise.reject(new OfficeEditorError("The editor returned an empty document."));
    }
    const next = this.writes.then(async () => {
      const temporary = `${path}.jarvis-tmp`;
      await writeFile(temporary, bytes);
      await rename(temporary, path);
    });
    this.writes = next.catch(() => undefined);
    return next;
  }

  private ensureView(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const root = this.deps.root!;
    const officeSession = electronSession.fromPartition(PARTITION);
    configureOfficeSession(officeSession, root);
    const view = new WebContentsView({
      webPreferences: {
        session: officeSession,
        preload: this.deps.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webviewTag: false,
        spellcheck: false,
      },
    });
    const contents = view.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.ipc.on("jarvis:office-reply", (_event, raw: unknown) => this.reply(raw));
    contents.ipc.on("jarvis:office-event", (_event, raw: unknown) => this.event(raw));
    contents.on("render-process-gone", () => {
      this.loaded = false;
      this.view = undefined;
      this.placement.attach(undefined);
      this.failPending(new OfficeEditorError("The office editor stopped."));
      this.update({ status: "error", error: "The office editor stopped." });
    });
    this.loaded = false;
    this.view = view;
    this.placement.attach(view);
    void contents
      .loadURL(`${OFFICE_SCHEME}://app/${OFFICE_HOST_PAGE}`)
      .catch((error: unknown) => this.update({ status: "error", error: message(error) }));
    return view;
  }
}

function kindName(kind: OfficeDocumentKind): string {
  return kind === "word" ? "text document" : kind === "cell" ? "spreadsheet" : "presentation";
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toBuffer(value: unknown): Buffer {
  if (value instanceof Uint8Array) return Buffer.from(value);
  throw new OfficeEditorError("The editor returned no document.");
}

const configured = new WeakSet<Electron.Session>();

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".dic": "text/plain; charset=utf-8",
  ".aff": "text/plain; charset=utf-8",
};

/**
 * The scheme serves the host page, the converter (`/jarvis-x2t/`) and the editors (everything
 * else: they address their fonts and scripts from the root). No permission, no download.
 */
function configureOfficeSession(officeSession: Electron.Session, root: string): void {
  if (configured.has(officeSession)) return;
  configured.add(officeSession);
  officeSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  officeSession.setPermissionCheckHandler(() => false);
  officeSession.on("will-download", (event) => event.preventDefault());
  const editorRoot = resolve(root, "editor");
  const x2tRoot = resolve(root, "x2t");
  officeSession.protocol.handle(OFFICE_SCHEME, async (request) => {
    const url = new URL(request.url);
    const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (relativePath === OFFICE_HOST_PAGE) {
      return new Response(officeHostPage(), { headers: { "Content-Type": MIME[".html"]! } });
    }
    const [base, inner] = relativePath.startsWith(`${OFFICE_X2T_PREFIX}/`)
      ? [x2tRoot, relativePath.slice(OFFICE_X2T_PREFIX.length + 1)]
      : [editorRoot, relativePath];
    const file = resolve(base, normalize(inner));
    if (!file.startsWith(base + sep)) return new Response("Forbidden", { status: 403 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: {
          "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}
