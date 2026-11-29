import { useEffect, useRef, useState } from "react";

import type { ApprovalMode, ApprovalModeState } from "../../../contracts/approvals";
import { useTranslation, type MessageKey } from "../../i18n";

const MODE_COPY: Record<ApprovalMode, { label: MessageKey; description: MessageKey }> = {
  "read-only": { label: "approval.mode.readOnly", description: "approval.mode.readOnlyHint" },
  ask: { label: "approval.mode.ask", description: "approval.mode.askHint" },
  custom: { label: "approval.mode.custom", description: "approval.mode.customHint" },
  auto: { label: "approval.mode.auto", description: "approval.mode.autoHint" },
  full: { label: "approval.mode.full", description: "approval.mode.fullHint" },
};

/**
 * How the agent's actions are approved in this discussion (issue #53), chosen like the model. The
 * agency may lock it; the main process checks every change.
 */
export function ApprovalModeSelector({
  workspaceId,
  sessionId,
}: {
  readonly workspaceId: string;
  readonly sessionId: string;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<ApprovalModeState | undefined>();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    window.piApp
      ?.getApprovalMode({ workspaceId, sessionId })
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [workspaceId, sessionId]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  if (!state) return null;
  const current = MODE_COPY[state.mode];
  return (
    <div className="approval-mode" ref={root}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("approval.mode.label", { mode: t(current.label) })}
        className="approval-mode__trigger"
        data-mode={state.mode}
        data-testid="approval-mode"
        disabled={state.locked}
        title={state.locked ? t("approval.mode.locked") : t(current.description)}
        type="button"
        onClick={() => setOpen((value) => !value)}
      >
        {t(current.label)}
      </button>
      {open ? (
        <div
          aria-label={t("approval.mode.menu")}
          className="approval-mode__menu"
          role="menu"
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        >
          {state.offeredModes.map((mode) => (
            <button
              key={mode}
              aria-checked={mode === state.mode}
              className="approval-mode__item"
              role="menuitemradio"
              type="button"
              onClick={() => {
                setOpen(false);
                window.piApp
                  ?.setApprovalMode({ workspaceId, sessionId }, mode)
                  .then(setState)
                  .catch(console.error);
              }}
            >
              <span className="approval-mode__item-label">{t(MODE_COPY[mode].label)}</span>
              <span className="approval-mode__item-hint">{t(MODE_COPY[mode].description)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
