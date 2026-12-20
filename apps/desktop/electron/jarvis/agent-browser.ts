/**
 * Navigateur intégré piloté par l'agent (issue #28, décision D14).
 *
 * - Une `WebContentsView` dans une session à part (`persist:jarvis-browser`), sandboxée, sans
 *   Node, sans permissions (caméra, micro, position, notifications…), sans téléchargements ni
 *   nouvelles fenêtres. Ses connexions (cookies) sont gardées d'un lancement à l'autre (issue #80) :
 *   celles que l'utilisateur fait dans Jarvis et celles qu'il importe de son navigateur ; il les
 *   voit et les révoque dans Réglages › Réseau.
 * - Toutes ses requêtes passent par la passerelle réseau (`session-created` y installe le garde
 *   Chromium) : intranet par défaut, chaque accès signalé à l'utilisateur.
 * - Seules les adresses http et https sont ouvertes.
 * - L'utilisateur voit la page dans l'onglet « Navigateur » du panneau latéral, avec la dernière
 *   action de l'agent ; les éléments touchés sont surlignés.
 * - Les scripts de lecture et d'action tournent dans un monde isolé : la page ne peut pas les
 *   modifier. Son contenu est donné à l'agent comme une donnée, jamais comme une consigne.
 */
import { WebContentsView, session as electronSession } from "electron";
import type { BrowserWindow } from "electron";

import type { BrowserActivity, BrowserBounds, BrowserState } from "../../contracts/browser";
import {
  clickScript,
  fillScript,
  normalizeBrowserUrl,
  parseSnapshot,
  snapshotScript,
  type PageSnapshot,
} from "./agent-browser-page";
import { NativeViewPlacement } from "./native-view-placement";

const PARTITION = "persist:jarvis-browser";
const ISOLATED_WORLD = 1028;
const LOAD_TIMEOUT_MS = 30_000;

export class BrowserError extends Error {}

export interface AgentBrowserEvents {
  readonly onState: (state: BrowserState) => void;
  readonly onActivity: (activity: BrowserActivity) => void;
}

export class AgentBrowser {
  private view: WebContentsView | undefined;
  private readonly placement = new NativeViewPlacement();
  /** Pendant un outil du navigateur, les adresses que l'assistant actif permet (issue #99). */
  private agentLimit: ((url: string) => boolean) | undefined;

  constructor(private readonly events: AgentBrowserEvents) {}

  /** Restreint les navigations (liens, redirections) jusqu'au prochain appel. */
  limitAgent(limit: ((url: string) => boolean) | undefined): void {
    this.agentLimit = limit;
  }

  private navigable(url: string): boolean {
    return normalizeBrowserUrl(url) !== undefined && (this.agentLimit?.(url) ?? true);
  }

  state(): BrowserState {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed()) {
      return { url: "", title: "", loading: false, canGoBack: false, canGoForward: false };
    }
    const url = contents.getURL();
    return {
      url: url === "about:blank" ? "" : url,
      title: contents.getTitle(),
      loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
    };
  }

  /** Shows the page in `window` at `bounds`, or hides it (an empty panel shows its message). */
  setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void {
    this.placement.setBounds(window, bounds);
  }

  /** Opens an address, typed by the user or asked for by the agent. */
  async open(input: string, by: "user" | "agent"): Promise<BrowserState> {
    const url = normalizeBrowserUrl(input);
    if (!url) throw new BrowserError(`Only http and https addresses can be opened: ${input}`);
    if (by === "agent") this.events.onActivity({ action: "open", target: url });
    const contents = this.ensureView().webContents;
    try {
      await withTimeout(contents.loadURL(url), LOAD_TIMEOUT_MS);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/ERR_BLOCKED_BY_CLIENT/.test(message)) {
        throw new BrowserError(
          `Jarvis's network gateway blocked ${new URL(url).host}: only the intranet and the hosts the agency allows can be reached.`,
        );
      }
      // A page that answers with an error is still a page; anything else is a failure.
      if (!/ERR_ABORTED|ERR_HTTP_RESPONSE_CODE_FAILURE/.test(message)) {
        throw new BrowserError(`Could not open ${url}: ${message}`);
      }
    }
    return this.state();
  }

  navigate(action: "back" | "forward" | "reload" | "stop"): void {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed()) return;
    if (action === "back" && contents.navigationHistory.canGoBack())
      contents.navigationHistory.goBack();
    if (action === "forward" && contents.navigationHistory.canGoForward()) {
      contents.navigationHistory.goForward();
    }
    if (action === "reload") contents.reload();
    if (action === "stop") contents.stop();
  }

  async read(): Promise<PageSnapshot> {
    const contents = this.loadedContents();
    this.events.onActivity({ action: "read", target: contents.getURL() });
    await this.settle(contents);
    const page = parseSnapshot(await this.run(contents, snapshotScript()));
    if (!page) throw new BrowserError("The page could not be read.");
    return page;
  }

  async click(ref: string): Promise<string> {
    const contents = this.loadedContents();
    const label = await this.run(contents, clickScript(ref));
    if (typeof label !== "string") throw staleRef(ref);
    this.events.onActivity({ action: "click", target: label });
    // A click may start a navigation: wait for it to finish before reporting.
    await delay(300);
    await this.settle(contents);
    return label;
  }

  async fill(ref: string, value: string): Promise<string> {
    const contents = this.loadedContents();
    const label = await this.run(contents, fillScript(ref, value));
    if (typeof label !== "string") throw staleRef(ref);
    this.events.onActivity({ action: "fill", target: label });
    return label;
  }

  destroy(): void {
    const view = this.view;
    this.view = undefined;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }

  private loadedContents(): Electron.WebContents {
    const contents = this.view?.webContents;
    if (!contents || contents.isDestroyed() || this.state().url === "") {
      throw new BrowserError("No page is open: use browser_open first.");
    }
    return contents;
  }

  private async run(contents: Electron.WebContents, code: string): Promise<unknown> {
    return contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code }]);
  }

  private async settle(contents: Electron.WebContents): Promise<void> {
    if (!contents.isLoading()) return;
    await withTimeout(
      new Promise<void>((resolve) => contents.once("did-stop-loading", () => resolve())),
      LOAD_TIMEOUT_MS,
    ).catch(() => undefined);
  }

  private ensureView(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const browserSession = agentBrowserSession();
    const view = new WebContentsView({
      webPreferences: {
        session: browserSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false,
      },
    });
    const contents = view.webContents;
    // New windows open in the same view, when they are web addresses.
    contents.setWindowOpenHandler(({ url }) => {
      const target = normalizeBrowserUrl(url);
      if (target && this.navigable(target)) void contents.loadURL(target).catch(() => undefined);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
      if (!this.navigable(url)) event.preventDefault();
    });
    contents.on("will-redirect", (event, url) => {
      if (!this.navigable(url)) event.preventDefault();
    });
    const push = () => this.events.onState(this.state());
    for (const name of [
      "did-start-loading",
      "did-stop-loading",
      "did-navigate",
      "did-navigate-in-page",
      "did-finish-load",
      "page-title-updated",
    ] as const) {
      contents.on(name as "did-start-loading", push);
    }
    this.view = view;
    this.placement.attach(view);
    return view;
  }
}

const configured = new WeakSet<Electron.Session>();

/** The built-in browser's session, shared with the sign-ins screen (issue #80). */
export function agentBrowserSession(): Electron.Session {
  const browserSession = electronSession.fromPartition(PARTITION);
  configureBrowserSession(browserSession);
  return browserSession;
}

function configureBrowserSession(browserSession: Electron.Session): void {
  if (configured.has(browserSession)) return;
  configured.add(browserSession);
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.on("will-download", (event) => event.preventDefault());
  // A plain Chrome user agent: neither Electron nor Jarvis is announced to the sites.
  browserSession.setUserAgent(
    browserSession.getUserAgent().replace(/\s(Electron|jarvis|Jarvis|pi-desktop)\/\S+/g, ""),
  );
}

function staleRef(ref: string): BrowserError {
  return new BrowserError(
    `Element ${ref} is not on the page any more: call browser_read to get fresh element numbers.`,
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
