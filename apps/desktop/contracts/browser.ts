/** The built-in browser the agent drives (issue #28). */

/** What the browser shows; pushed to the renderer on every change. */
export interface BrowserState {
  readonly url: string;
  readonly title: string;
  readonly loading: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
}

/** One agent action, shown to the user in the browser panel. */
export interface BrowserActivity {
  readonly action: "open" | "read" | "click" | "fill";
  /** The address opened, or the element acted on. */
  readonly target: string;
}

/** Where the page is drawn, in the window's coordinates; null hides it. */
export interface BrowserBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const EMPTY_BROWSER_STATE: BrowserState = {
  url: "",
  title: "",
  loading: false,
  canGoBack: false,
  canGoForward: false,
};

/** A profile of a browser installed for the user, whose sign-ins can be imported (issue #80). */
export interface BrowserProfile {
  readonly id: string;
  /** "Chrome", "Firefox"… and the profile's own name. */
  readonly browser: string;
  readonly name: string;
  /** Why its sign-ins cannot be imported, when they cannot (translated by the settings screen). */
  readonly unsupported?: "windows" | "unsupported";
}

/** A site of a profile or of the built-in browser, with how many cookies it holds. Never a value. */
export interface BrowserSite {
  readonly domain: string;
  readonly cookies: number;
}

/** A site the built-in browser is signed in to, and where that sign-in came from. */
export interface BrowserConnection extends BrowserSite {
  /** "Chrome — Personne 1" when imported; absent when the user signed in inside Jarvis. */
  readonly importedFrom?: string;
  readonly importedAt?: string;
}

export interface BrowserImportResult {
  readonly domains: readonly string[];
  readonly cookies: number;
}
