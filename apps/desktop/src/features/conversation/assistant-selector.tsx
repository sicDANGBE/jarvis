import { useEffect, useRef, useState } from "react";

import type { AssistantCatalog } from "../../../contracts/assistants";
import { localizedText } from "../../../contracts/packages";
import { useTranslation } from "../../i18n";

/**
 * Who answers in this discussion (decision D25, issue #93): Jarvis or one of its assistants,
 * chosen like the model. Choosing runs `/assistant <id>`, the same path as typing it; the main
 * process applies the assistant's sheets. `refreshKey` changes when the assistant changes by
 * another way (`@name`, a proposal accepted), so the label follows.
 */
export function AssistantSelector({
  sessionId,
  refreshKey,
  disabled,
}: {
  readonly sessionId: string;
  readonly refreshKey?: string;
  readonly disabled?: boolean;
}) {
  const { t, locale } = useTranslation();
  const [catalog, setCatalog] = useState<AssistantCatalog | undefined>();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    window.piApp
      ?.getAssistants(sessionId)
      .then((next) => {
        if (active) setCatalog(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [sessionId, refreshKey, open]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  if (!catalog || catalog.assistants.length === 0) return null;
  const current = catalog.assistants.find((assistant) => assistant.id === catalog.activeId);
  const label = current ? localizedText(current.name, locale) : t("assistants.selector.jarvis");
  const choose = (id: string | undefined) => {
    setOpen(false);
    if (id === catalog.activeId) return;
    window.piApp
      ?.submitComposer(`/assistant ${id ?? "off"}`)
      .then(() => window.piApp?.getAssistants(sessionId))
      .then((next) => {
        if (next) setCatalog(next);
      })
      .catch(console.error);
  };
  return (
    <div className="approval-mode assistant-selector" ref={root}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("assistants.selector.label", { name: label })}
        className="approval-mode__trigger"
        data-active={current ? "true" : undefined}
        data-testid="assistant-selector"
        disabled={disabled}
        title={t("assistants.selector.hint")}
        type="button"
        onClick={() => setOpen((value) => !value)}
      >
        {current?.icon ? <span aria-hidden="true">{current.icon} </span> : null}
        {label}
      </button>
      {open ? (
        <div
          aria-label={t("assistants.selector.menu")}
          className="approval-mode__menu"
          role="menu"
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        >
          <button
            aria-checked={!current}
            className="approval-mode__item"
            role="menuitemradio"
            type="button"
            onClick={() => choose(undefined)}
          >
            <span className="approval-mode__item-label">{t("assistants.selector.jarvis")}</span>
            <span className="approval-mode__item-hint">{t("assistants.selector.jarvisHint")}</span>
          </button>
          {catalog.assistants.map((assistant) => (
            <button
              key={assistant.id}
              aria-checked={assistant.id === catalog.activeId}
              className="approval-mode__item"
              role="menuitemradio"
              type="button"
              onClick={() => choose(assistant.id)}
            >
              <span className="approval-mode__item-label">
                {assistant.icon ? <span aria-hidden="true">{assistant.icon} </span> : null}
                {localizedText(assistant.name, locale)}
              </span>
              <span className="approval-mode__item-hint">
                {localizedText(assistant.reason, locale)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
