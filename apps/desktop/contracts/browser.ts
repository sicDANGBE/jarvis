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
