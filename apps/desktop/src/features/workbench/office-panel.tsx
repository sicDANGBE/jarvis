import { useEffect, useRef, useState } from "react";

import type { PiDesktopApi } from "../../../contracts/ipc";
import {
  EMPTY_OFFICE_EDITOR_STATE,
  type OfficeEditorState,
  type OfficeExportFormat,
} from "../../../contracts/office-editor";
import { useTranslation } from "../../i18n";
import { useNativeViewBounds } from "./use-native-view-bounds";

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(error);
}

/**
 * The embedded office suite (issue #81). The ONLYOFFICE editor is a native view the main process
 * draws over the viewport; this panel shows the open document, its save state, and lets the user
 * open another document or export a PDF.
 */
export function OfficePanel({ api }: { readonly api: PiDesktopApi | undefined }) {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<OfficeEditorState>(EMPTY_OFFICE_EDITOR_STATE);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    api
      .getOfficeEditorState()
      .then((initial) => {
        if (alive) setState(initial);
      })
      .catch(() => undefined);
    const off = api.onOfficeEditorState(setState);
    return () => {
      alive = false;
      off();
    };
  }, [api]);

  useNativeViewBounds(viewport, api?.setOfficeEditorBounds);

  const openDocument = () => {
    if (!api) return;
    setNotice("");
    api.officeEditorOpen().catch((error: unknown) => setNotice(errorText(error)));
  };

  const exportAs = (format: OfficeExportFormat) => {
    if (!api) return;
    setNotice("");
    api
      .officeEditorExport(format)
      .then((path) => setNotice(t("office.exported", { path })))
      .catch((error: unknown) => setNotice(errorText(error)));
  };

  const name = state.path ? state.path.split(/[\\/]/).pop() : "";
  const status =
    state.status === "error"
      ? t("office.status.error", { error: state.error ?? "" })
      : state.status === "idle"
        ? ""
        : t(`office.status.${state.status}`);

  return (
    <section
      className="drawio-panel office-panel"
      data-testid="office-panel"
      aria-label={t("office.title")}
    >
      {state.available ? (
        <div className="drawio-toolbar">
          <span className="drawio-file" title={state.path ?? ""} data-testid="office-file">
            {name}
          </span>
          <span className="drawio-status" data-testid="office-status" role="status">
            {status}
          </span>
          <button type="button" className="drawio-export" onClick={openDocument}>
            {t("office.open")}
          </button>
          {state.path ? (
            <button type="button" className="drawio-export" onClick={() => exportAs("pdf")}>
              {t("office.exportPdf")}
            </button>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p className="drawio-notice" role="status" data-testid="office-notice">
          {notice}
        </p>
      ) : null}
      <div className="browser-viewport" ref={viewport} data-testid="office-viewport">
        {state.path ? null : (
          <p className="browser-empty">
            {state.available ? t("office.empty") : t("office.unavailable")}
          </p>
        )}
      </div>
    </section>
  );
}
