/** The embedded office suite, ONLYOFFICE editors working offline (issue #81). */
export type OfficeDocumentKind = "word" | "cell" | "slide";

export interface OfficeEditorState {
  /** False when the editors are not installed with Jarvis (development without fetch-onlyoffice). */
  readonly available: boolean;
  /** The open document, absolute path; null when none is open. */
  readonly path: string | null;
  readonly kind: OfficeDocumentKind | null;
  readonly status: "idle" | "loading" | "ready" | "saving" | "saved" | "error";
  readonly error?: string;
}

export const EMPTY_OFFICE_EDITOR_STATE: OfficeEditorState = {
  available: false,
  path: null,
  kind: null,
  status: "idle",
};

/** Formats an open document can be written to, next to it. */
export const OFFICE_EXPORT_FORMATS = ["pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp"] as const;
export type OfficeExportFormat = (typeof OFFICE_EXPORT_FORMATS)[number];
