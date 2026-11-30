/**
 * Éditeur draw.io embarqué (issue #29, décision D14).
 *
 * - L'application web draw.io (Apache-2.0, version épinglée, `scripts/fetch-drawio.mjs`) est servie
 *   par le schéma local `jarvis-drawio://` dans une session à part : aucun accès réseau, ni pour la
 *   charger ni pour l'utiliser (paramètres `offline` et `stealth` ; les requêtes http et https de
 *   cette session restent soumises à la passerelle, qui les signalerait).
 * - Une page hôte de Jarvis contient l'éditeur en mode intégré (`embed=1&proto=json`) et relaie ses
 *   messages au process main par un preload dédié (IPC propre à cette vue).
 * - Le diagramme est un fichier `.drawio` du dossier de la discussion : chaque modification est
 *   enregistrée dans ce fichier, et seulement dans celui-ci ; l'export SVG ou PNG s'écrit à côté.
 */
import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { extname, join, normalize, relative, resolve, sep } from "node:path";

import { WebContentsView, session as electronSession } from "electron";
import type { BrowserWindow } from "electron";

import type { BrowserBounds } from "../../contracts/browser";
import type { DrawioExportFormat, DrawioState } from "../../contracts/drawio";
import { NativeViewPlacement } from "./native-view-placement";

export const DRAWIO_SCHEME = "jarvis-drawio";
const PARTITION = "jarvis-drawio";
const HOST_PAGE = "jarvis-host.html";
const EXPORT_TIMEOUT_MS = 30_000;
const MAX_DIAGRAM_BYTES = 20 * 1024 * 1024;

export const EMPTY_DIAGRAM =
  '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>\n';

export class DrawioError extends Error {}

/**
 * The diagram the agent or the user names: inside the discussion's folder, ending in `.drawio`.
 * Returns the absolute path, or throws.
 */
export function resolveDiagramPath(folder: string, input: string): string {
  const name = input.trim();
  if (!name) throw new DrawioError("path is required.");
  const absolute = resolve(folder, normalize(name));
  const inside = relative(resolve(folder), absolute);
  if (inside === "" || inside.startsWith("..") || inside.startsWith(sep)) {
    throw new DrawioError(`The diagram must be inside the discussion's folder: ${input}`);
  }
  if (extname(absolute).toLowerCase() !== ".drawio") {
    throw new DrawioError(`A draw.io diagram ends in .drawio: ${input}`);
  }
  return absolute;
}

/** The export written next to the diagram: `schema.drawio` → `schema.svg`. */
export function exportPath(diagram: string, format: DrawioExportFormat): string {
  return `${diagram.slice(0, -".drawio".length)}.${format}`;
}

/** The editor's address: embedded, offline, without any web service. */
export function editorUrl(locale: "fr" | "en"): string {
  const params = new URLSearchParams({
    embed: "1",
    proto: "json",
    spin: "1",
    offline: "1",
    stealth: "1",
    pwa: "0",
    gapi: "0",
    db: "0",
    od: "0",
    gh: "0",
    gl: "0",
    tr: "0",
    noExitBtn: "1",
    noSaveBtn: "1",
    saveAndExit: "0",
    libraries: "1",
    lang: locale,
  });
  return `index.html?${params.toString()}`;
}

/** Jarvis's host page: the editor in a frame, its messages relayed by the preload. */
export function hostPage(locale: "fr" | "en"): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${DRAWIO_SCHEME}:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>html,body,iframe{margin:0;border:0;width:100%;height:100%;overflow:hidden;display:block}</style>
</head><body>
<iframe id="editor" src="${editorUrl(locale)}"></iframe>
<script>
const frame = document.getElementById("editor");
window.addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow || typeof event.data !== "string") return;
  window.jarvisDrawio.send(event.data);
});
window.jarvisDrawio.onMessage((message) => frame.contentWindow.postMessage(message, "*"));
</script>
</body></html>`;
}

export interface DrawioEditorDeps {
  readonly root: string | undefined;
  readonly preload: string;
  readonly locale: () => "fr" | "en";
  readonly onState: (state: DrawioState) => void;
}

interface PendingExport {
  readonly resolve: (data: string) => void;
  readonly reject: (error: Error) => void;
}

export class DrawioEditor {
  private view: WebContentsView | undefined;
  private readonly placement = new NativeViewPlacement();
  private current: DrawioState;
  private ready = false;
  private pendingExport: PendingExport | undefined;
  private writes: Promise<void> = Promise.resolve();

  constructor(private readonly deps: DrawioEditorDeps) {
    this.current = { available: this.available(), path: null, status: "idle" };
  }

  available(): boolean {
    return this.deps.root !== undefined && existsSync(join(this.deps.root, "index.html"));
  }

  state(): DrawioState {
    return this.current;
  }

  setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void {
    this.placement.setBounds(window, bounds);
  }

  /** Opens a diagram (created empty when the file does not exist yet). */
  async open(path: string): Promise<DrawioState> {
    if (!this.available()) {
      throw new DrawioError("The draw.io editor is not installed with this build of Jarvis.");
    }
    let xml = EMPTY_DIAGRAM;
    if (existsSync(path)) {
      const content = await readFile(path, "utf8");
      if (Buffer.byteLength(content) > MAX_DIAGRAM_BYTES)
        throw new DrawioError("Diagram too large.");
      xml = content;
    } else {
      await this.write(path, EMPTY_DIAGRAM);
    }
    this.update({ path, status: "loading" });
    this.ensureView();
    // The agent's next action (an export) needs the diagram in the editor: wait for it.
    await this.whenReady();
    this.load(xml);
    return this.current;
  }

  /** Exports the open diagram next to it; returns the written file. */
  async export(format: DrawioExportFormat): Promise<string> {
    const path = this.current.path;
    if (!path || !this.ready || this.current.status === "loading") {
      throw new DrawioError("No diagram is open in the editor: use drawio_open first.");
    }
    if (this.pendingExport) throw new DrawioError("An export is already running.");
    const data = await new Promise<string>((resolveExport, rejectExport) => {
      const timer = setTimeout(() => {
        this.pendingExport = undefined;
        rejectExport(new DrawioError("The editor did not export the diagram in time."));
      }, EXPORT_TIMEOUT_MS);
      this.pendingExport = {
        resolve: (value) => {
          clearTimeout(timer);
          resolveExport(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          rejectExport(error);
        },
      };
      this.post({
        action: "export",
        format: format === "png" ? "png" : "xmlsvg",
        spinKey: "export",
        ...(format === "png" ? { scale: 2, border: 10 } : { border: 10 }),
      });
    });
    const target = exportPath(path, format);
    const match = /^data:[^;,]+(;base64)?,(.*)$/s.exec(data);
    if (!match) throw new DrawioError("The editor returned an unreadable export.");
    const bytes = match[1]
      ? Buffer.from(match[2]!, "base64")
      : Buffer.from(decodeURIComponent(match[2]!), "utf8");
    await this.writeBytes(target, bytes);
    return target;
  }

  destroy(): void {
    const view = this.view;
    this.view = undefined;
    this.placement.attach(undefined);
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }

  private readyWaiters: (() => void)[] = [];

  private whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise<void>((resolveReady, rejectReady) => {
      const timer = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((waiter) => waiter !== done);
        this.update({ status: "error", error: "The draw.io editor did not start." });
        rejectReady(new DrawioError("The draw.io editor did not start."));
      }, EXPORT_TIMEOUT_MS);
      const done = () => {
        clearTimeout(timer);
        resolveReady();
      };
      this.readyWaiters.push(done);
    });
  }

  private update(patch: Partial<DrawioState>): void {
    const next: DrawioState = { ...this.current, ...patch, available: this.available() };
    if (patch.status !== "error" && next.error !== undefined) {
      const { error: _error, ...rest } = next;
      this.current = rest;
    } else {
      this.current = next;
    }
    this.deps.onState(this.current);
  }

  private load(xml: string): void {
    this.post({ action: "load", xml, autosave: 1, modified: "unsavedChanges" });
    this.update({ status: "ready" });
  }

  private post(message: Record<string, unknown>): void {
    const contents = this.view?.webContents;
    if (contents && !contents.isDestroyed())
      contents.send("jarvis:drawio-message", JSON.stringify(message));
  }

  /** A message from the editor (through the host page and the preload). */
  private receive(raw: unknown): void {
    if (typeof raw !== "string" || raw.length > MAX_DIAGRAM_BYTES * 2) return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (message.event) {
      case "init": {
        this.ready = true;
        const waiters = this.readyWaiters;
        this.readyWaiters = [];
        for (const waiter of waiters) waiter();
        return;
      }
      case "autosave":
      case "save": {
        const path = this.current.path;
        if (!path || typeof message.xml !== "string") return;
        this.update({ status: "saving" });
        this.write(path, message.xml).then(
          () => this.update({ status: "saved" }),
          (error: unknown) =>
            this.update({
              status: "error",
              error: error instanceof Error ? error.message : String(error),
            }),
        );
        return;
      }
      case "export": {
        const pending = this.pendingExport;
        this.pendingExport = undefined;
        if (typeof message.data === "string") pending?.resolve(message.data);
        else pending?.reject(new DrawioError("The editor returned no export."));
        return;
      }
      default:
        return;
    }
  }

  private write(path: string, text: string): Promise<void> {
    return this.writeBytes(path, Buffer.from(text, "utf8"));
  }

  /** Writes one file at a time, through a temporary file, so a diagram is never half written. */
  private writeBytes(path: string, bytes: Buffer): Promise<void> {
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
    const drawioSession = electronSession.fromPartition(PARTITION);
    configureDrawioSession(drawioSession, root, () => hostPage(this.deps.locale()));
    const view = new WebContentsView({
      webPreferences: {
        session: drawioSession,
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
    contents.ipc.on("jarvis:drawio-message", (_event, raw: unknown) => this.receive(raw));
    contents.on("render-process-gone", () => {
      this.ready = false;
      this.update({ status: "error", error: "The draw.io editor stopped." });
    });
    this.ready = false;
    this.view = view;
    this.placement.attach(view);
    void contents.loadURL(`${DRAWIO_SCHEME}://app/${HOST_PAGE}`).catch((error: unknown) =>
      this.update({
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return view;
  }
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
};

/** The editor's files, from its folder only; no permission, no download. */
function configureDrawioSession(
  drawioSession: Electron.Session,
  root: string,
  host: () => string,
): void {
  if (configured.has(drawioSession)) return;
  configured.add(drawioSession);
  drawioSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  drawioSession.setPermissionCheckHandler(() => false);
  drawioSession.on("will-download", (event) => event.preventDefault());
  drawioSession.protocol.handle(DRAWIO_SCHEME, async (request) => {
    const url = new URL(request.url);
    const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (relativePath === HOST_PAGE) {
      return new Response(host(), { headers: { "Content-Type": MIME[".html"]! } });
    }
    const file = resolve(root, normalize(relativePath));
    if (!file.startsWith(resolve(root) + sep)) return new Response("Forbidden", { status: 403 });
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
