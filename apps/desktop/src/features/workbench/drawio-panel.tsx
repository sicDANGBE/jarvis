import { useEffect, useRef, useState } from "react";

import {
  EMPTY_DRAWIO_STATE,
  type DrawioExportFormat,
  type DrawioState,
} from "../../../contracts/drawio";
import type { PiDesktopApi } from "../../../contracts/ipc";
import { useTranslation } from "../../i18n";
import { useNativeViewBounds } from "./use-native-view-bounds";

/**
 * The embedded draw.io editor (issue #29). The editor is a native view the main process draws over
 * the viewport; this panel shows the open file, its save state and the export buttons.
 */
export function DrawioPanel({ api }: { readonly api: PiDesktopApi | undefined }) {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<DrawioState>(EMPTY_DRAWIO_STATE);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    api
      .getDrawioState()
      .then((initial) => {
        if (alive) setState(initial);
      })
      .catch(() => undefined);
    const off = api.onDrawioState(setState);
    return () => {
      alive = false;
      off();
    };
  }, [api]);

  useNativeViewBounds(viewport, api?.setDrawioBounds);

  const exportAs = (format: DrawioExportFormat) => {
    if (!api) return;
    setNotice("");
    api
      .drawioExport(format)
      .then((path) => setNotice(t("drawio.exported", { path })))
      .catch((error: unknown) =>
        setNotice(
          error instanceof Error
            ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
            : String(error),
        ),
      );
  };

  const name = state.path ? state.path.split(/[\\/]/).pop() : "";
  const status =
    state.status === "error"
      ? t("drawio.status.error", { error: state.error ?? "" })
      : state.status === "idle"
        ? ""
        : t(`drawio.status.${state.status}`);

  return (
    <section className="drawio-panel" data-testid="drawio-panel" aria-label={t("drawio.title")}>
      {state.path ? (
        <div className="drawio-toolbar">
          <span className="drawio-file" title={state.path}>
            {name}
          </span>
          <span className="drawio-status" data-testid="drawio-status" role="status">
            {status}
          </span>
          <button type="button" className="drawio-export" onClick={() => exportAs("svg")}>
            {t("drawio.exportSvg")}
          </button>
          <button type="button" className="drawio-export" onClick={() => exportAs("png")}>
            {t("drawio.exportPng")}
          </button>
        </div>
      ) : null}
      {notice ? (
        <p className="drawio-notice" role="status" data-testid="drawio-notice">
          {notice}
        </p>
      ) : null}
      <div className="browser-viewport" ref={viewport} data-testid="drawio-viewport">
        {state.path ? null : (
          <p className="browser-empty">
            {state.available ? t("drawio.empty") : t("drawio.unavailable")}
          </p>
        )}
      </div>
    </section>
  );
}
