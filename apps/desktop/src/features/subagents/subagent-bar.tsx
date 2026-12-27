import type { SubagentRow } from "../../../contracts/subagents";
import { useTranslation } from "../../i18n";
import { formatTokens } from "../conversation/context-meter";

interface SubagentBarProps {
  readonly rows: readonly SubagentRow[];
  readonly onOpen: (target: { readonly workspaceId: string; readonly sessionId: string }) => void;
}

/**
 * Above the composer (issue #88): the thread's background sub-agents, what each one costs, and
 * the approvals they wait on, answered here without leaving the thread.
 */
export function SubagentBar({ rows, onOpen }: SubagentBarProps) {
  const { t } = useTranslation();
  if (rows.length === 0) return null;
  const answer = (row: SubagentRow, requestId: string, confirmed: boolean) => {
    window.piApp
      ?.respondToHostUiRequest(row.workspaceId, row.sessionId, { requestId, confirmed })
      .catch(() => undefined);
  };
  const choose = (row: SubagentRow, requestId: string, value: string) => {
    window.piApp
      ?.respondToHostUiRequest(row.workspaceId, row.sessionId, { requestId, value })
      .catch(() => undefined);
  };
  const total = rows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  const paid = rows.some((row) => !row.subscription && row.costUsd !== undefined);
  return (
    <section className="subagent-bar" data-testid="subagent-bar">
      <header className="subagent-bar__header">
        <span>{t("subagents.bar.title", { count: rows.length })}</span>
        {paid ? (
          <span data-testid="subagent-total">
            {t("subagents.bar.total", { cost: total.toFixed(2) })}
          </span>
        ) : null}
      </header>
      <ul>
        {rows.map((row) => (
          <li
            key={row.id}
            className="subagent-bar__item"
            data-testid="subagent-row"
            style={{ paddingInlineStart: `calc(${row.depth - 1} * var(--space-4))` }}
          >
            <div className="subagent-bar__line">
              <button
                type="button"
                className="subagent-bar__title"
                onClick={() => onOpen({ workspaceId: row.workspaceId, sessionId: row.sessionId })}
              >
                {row.title}
              </button>
              <span className={`subagent-bar__status subagent-bar__status--${row.status}`}>
                {t(`subagents.status.${row.status}`)}
              </span>
              <span className="subagent-bar__usage" data-testid="subagent-usage">
                {row.costUsd === undefined
                  ? t("subagents.usage.none")
                  : [
                      row.subscription
                        ? t("subagents.usage.subscription")
                        : t("subagents.usage.cost", { cost: row.costUsd.toFixed(2) }),
                      t("subagents.usage.tokens", { tokens: formatTokens(row.tokens ?? 0) }),
                      ...(row.cacheRate === undefined
                        ? []
                        : [t("subagents.usage.cache", { rate: Math.round(row.cacheRate * 100) })]),
                    ].join(" · ")}
              </span>
            </div>
            {row.questions.map((question) => (
              <div key={question.requestId} className="subagent-bar__question" role="group">
                <span>
                  <strong>{question.title}</strong>
                  {question.message ? ` ${question.message}` : ""}
                </span>
                {question.kind === "confirm" ? (
                  <span className="subagent-bar__actions">
                    <button
                      type="button"
                      className="button button--secondary"
                      onClick={() => answer(row, question.requestId, false)}
                    >
                      {t("subagents.question.deny")}
                    </button>
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={() => answer(row, question.requestId, true)}
                    >
                      {t("subagents.question.allow")}
                    </button>
                  </span>
                ) : question.options ? (
                  <span className="subagent-bar__actions">
                    {question.options.map((option, index) => (
                      <button
                        key={option}
                        type="button"
                        className={`button ${index === 0 ? "button--primary" : "button--secondary"}`}
                        onClick={() => choose(row, question.requestId, option)}
                      >
                        {option}
                      </button>
                    ))}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="button button--secondary"
                    onClick={() =>
                      onOpen({ workspaceId: row.workspaceId, sessionId: row.sessionId })
                    }
                  >
                    {t("subagents.question.open")}
                  </button>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
