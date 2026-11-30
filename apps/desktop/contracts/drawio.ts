/** The embedded draw.io editor (issue #29). */
export interface DrawioState {
  /** False when the editor is not installed with Jarvis (development without fetch-drawio). */
  readonly available: boolean;
  /** The open diagram, absolute path; null when none is open. */
  readonly path: string | null;
  readonly status: "idle" | "loading" | "ready" | "saving" | "saved" | "error";
  readonly error?: string;
}

export const EMPTY_DRAWIO_STATE: DrawioState = { available: false, path: null, status: "idle" };

export type DrawioExportFormat = "svg" | "png";
