import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionContextDetails, SessionContextPartKind } from "@jarvis/session-driver";

import type { WorkspaceSessionTarget } from "../../../contracts/desktop-state";
import { useTranslation, type MessageKey } from "../../i18n";
import { trapDialogFocus } from "../../ui/dialog-focus";
import { formatTokens } from "./context-meter";

const PART_LABELS: Readonly<Record<SessionContextPartKind, MessageKey>> = {
  system: "context.part.system",
  memory: "context.part.memory",
  skills: "context.part.skills",
  tools: "context.part.tools",
  summary: "context.part.summary",
  messages: "context.part.messages",
  toolResults: "context.part.toolResults",
  attachments: "context.part.attachments",
};

/** The raw view stays readable: a very long context is cut on screen, never in the export. */
const RAW_PREVIEW_CHARS = 200_000;
const SHOWN_TURNS = 20;

/**
 * The context panel (issue #82): what fills the context of the next request, part by part
 * (their sum is the gauge's count), the tokens of each turn and of the thread explained, the
 * raw request with the vault's secrets masked, its JSON export, and a compaction that runs while
 * the conversation goes on.
 */
export function ContextPanel({
  target,
  onClose,
}: {
  readonly target: WorkspaceSessionTarget;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState<SessionContextDetails | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [compacting, setCompacting] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const load = useCallback(() => {
    window.piApp
      ?.getSessionContext(target)
      .then((next) => {
        setDetails(next);
        setError(undefined);
      })
      .catch((reason: unknown) => setError(messageOf(reason)));
  }, [target]);
  useEffect(load, [load]);
  useEffect(() => {
    dialog.current?.querySelector<HTMLElement>("button")?.focus();
  }, []);

  const compact = () => {
    setCompacting(true);
    setNotice(t("context.compacting"));
    window.piApp
      ?.compactSessionInBackground(target)
      .then(() => {
        setNotice(t("context.compacted"));
        load();
      })
      .catch((reason: unknown) => {
        setNotice(undefined);
        setError(messageOf(reason));
      })
      .finally(() => setCompacting(false));
  };
  const exportJson = () => {
    window.piApp
      ?.exportSessionContext(target)
      .then((path) => {
        if (path) setNotice(t("context.exported", { path }));
      })
      .catch((reason: unknown) => setError(messageOf(reason)));
  };

  const percentOf = (tokens: number) =>
    details && details.tokens > 0 ? (tokens / details.tokens) * 100 : 0;
  const raw = details ? JSON.stringify(details.raw, null, 2) : "";

  return (
    <div
      className="tree-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        aria-label={t("context.title")}
        aria-modal="true"
        className="tree-modal context-panel"
        data-testid="context-panel"
        role="dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
          if (event.key === "Tab") trapDialogFocus(event, dialog.current);
        }}
      >
        <div className="context-panel__header">
          <h2 className="tree-modal__title">{t("context.title")}</h2>
          <button className="button button--secondary" type="button" onClick={onClose}>
            {t("context.close")}
          </button>
        </div>

        {details ? (
          <>
            <p className="context-panel__headline" data-testid="context-total">
              {t("context.headline", {
                tokens: formatTokens(details.tokens),
                window: formatTokens(details.contextWindow),
                percent: String(Math.round((details.tokens / details.contextWindow) * 100)),
              })}
              {details.estimated ? ` · ${t("context.estimated")}` : ""}
            </p>
            <div className="context-panel__bar" aria-hidden="true">
              {details.parts
                .filter((part) => part.tokens > 0)
                .map((part) => (
                  <span
                    key={part.kind}
                    className="context-panel__segment"
                    data-kind={part.kind}
                    style={{ width: `${(part.tokens / details.contextWindow) * 100}%` }}
                  />
                ))}
            </div>
            <ul className="context-panel__parts">
              {details.parts.map((part) => (
                <li
                  key={part.kind}
                  className="context-panel__part"
                  data-testid={`context-part-${part.kind}`}
                  data-tokens={part.tokens}
                >
                  <span className="context-panel__swatch" data-kind={part.kind} />
                  <span className="context-panel__label">{t(PART_LABELS[part.kind])}</span>
                  <span className="context-panel__value">
                    {formatTokens(part.tokens)} · {Math.round(percentOf(part.tokens))}%
                  </span>
                </li>
              ))}
            </ul>
            <p className="context-panel__note">
              {details.compactAtTokens === undefined
                ? t("context.compactionOff")
                : t("context.compactsAt", { tokens: formatTokens(details.compactAtTokens) })}{" "}
              {t("context.partsNote")}
            </p>

            <section className="context-panel__section">
              <h3 className="context-panel__heading">{t("context.cacheTitle")}</h3>
              <p className="context-panel__note" data-testid="context-explanation">
                {t("context.cacheExplanation")}
              </p>
              <dl className="context-panel__totals">
                <dt>{t("context.input")}</dt>
                <dd>{formatTokens(details.totals.input)}</dd>
                <dt>{t("context.output")}</dt>
                <dd>{formatTokens(details.totals.output)}</dd>
                <dt>{t("context.cacheRead")}</dt>
                <dd>{formatTokens(details.totals.cacheRead)}</dd>
                <dt>{t("context.cacheWrite")}</dt>
                <dd>{formatTokens(details.totals.cacheWrite)}</dd>
              </dl>
              {details.turns.length > 0 ? (
                <table className="context-panel__turns">
                  <thead>
                    <tr>
                      <th>{t("context.turn")}</th>
                      <th>{t("context.input")}</th>
                      <th>{t("context.output")}</th>
                      <th>{t("context.cacheRead")}</th>
                      <th>{t("context.cacheWrite")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.turns.slice(-SHOWN_TURNS).map((turn, index, shown) => (
                      <tr key={turn.userMessageId}>
                        <td>{details.turns.length - shown.length + index + 1}</td>
                        <td>{formatTokens(turn.tokens.input)}</td>
                        <td>{formatTokens(turn.tokens.output)}</td>
                        <td>{formatTokens(turn.tokens.cacheRead)}</td>
                        <td>{formatTokens(turn.tokens.cacheWrite)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </section>

            <div className="context-panel__actions">
              <button
                className="button button--secondary"
                type="button"
                disabled={compacting || details.compacting}
                onClick={compact}
              >
                {t("context.compact")}
              </button>
              <button
                className="button button--secondary"
                type="button"
                aria-expanded={showRaw}
                onClick={() => setShowRaw((value) => !value)}
              >
                {showRaw ? t("context.hideRaw") : t("context.showRaw")}
              </button>
              <button className="button button--secondary" type="button" onClick={exportJson}>
                {t("context.export")}
              </button>
            </div>
            {showRaw ? (
              <pre className="context-panel__raw" data-testid="context-raw">
                {raw.length > RAW_PREVIEW_CHARS
                  ? `${raw.slice(0, RAW_PREVIEW_CHARS)}\n… ${t("context.rawCut")}`
                  : raw}
              </pre>
            ) : null}
          </>
        ) : error ? null : (
          <p className="context-panel__note">{t("context.loading")}</p>
        )}
        {notice ? (
          <p className="app-config-message" role="status">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p className="app-config-message app-config-message--error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function messageOf(reason: unknown): string {
  const message = reason instanceof Error ? reason.message : String(reason);
  return message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, "");
}
