import { useCallback, useEffect, useMemo, useState } from "react";

import type { AuditEvent, AuditQuery, AuditState } from "../../../contracts/audit";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup, SettingsRow } from "./settings-utils";

type Period = "today" | "week" | "month" | "all";
type Kind = "all" | "tool-call" | "secret-access" | "command-run" | "setting-changed";

const PERIODS: readonly { readonly value: Period; readonly label: MessageKey }[] = [
  { value: "today", label: "activity.period.today" },
  { value: "week", label: "activity.period.week" },
  { value: "month", label: "activity.period.month" },
  { value: "all", label: "activity.period.all" },
];
const KINDS: readonly { readonly value: Kind; readonly label: MessageKey }[] = [
  { value: "all", label: "activity.kind.all" },
  { value: "tool-call", label: "activity.kind.tool" },
  { value: "command-run", label: "activity.kind.command" },
  { value: "secret-access", label: "activity.kind.secret" },
  { value: "setting-changed", label: "activity.kind.setting" },
];
const TYPE_LABELS: Readonly<Record<string, MessageKey>> = {
  "tool-call": "activity.kind.tool",
  "command-run": "activity.kind.command",
  "secret-access": "activity.kind.secret",
  "setting-changed": "activity.kind.setting",
  "assistant-changed": "activity.type.assistant",
  "assistant-saved": "activity.type.assistantSaved",
  "watch-started": "activity.type.watchStarted",
  "watch-woke": "activity.type.watchWoke",
  "watch-ended": "activity.type.watchEnded",
  "mission-approved": "activity.type.missionApproved",
  "mission-run": "activity.type.missionRun",
  "audit-started": "activity.type.started",
  "audit-stopped": "activity.type.stopped",
  "audit-purged": "activity.type.purged",
  "audit-chain-broken": "activity.type.broken",
  anchor: "activity.type.anchor",
};

const STEP_LABELS: Readonly<Record<string, MessageKey>> = {
  started: "activity.step.started",
  finished: "activity.step.finished",
};
const DECIDER_LABELS: Readonly<Record<string, MessageKey>> = {
  user: "activity.by.user",
  rule: "activity.by.rule",
  reviewer: "activity.by.reviewer",
  automatic: "activity.by.automatic",
};

function periodStart(period: Period): string | undefined {
  if (period === "all") return undefined;
  const start = new Date();
  if (period === "today") start.setHours(0, 0, 0, 0);
  else start.setTime(start.getTime() - (period === "week" ? 7 : 30) * 24 * 60 * 60 * 1000);
  return start.toISOString();
}

/** One row per tool call (all its steps), one per other event. */
interface ActivityRow {
  readonly key: string;
  readonly first: AuditEvent;
  readonly steps: readonly AuditEvent[];
}

function groupRows(events: readonly AuditEvent[]): ActivityRow[] {
  const rows: ActivityRow[] = [];
  const byCall = new Map<string, AuditEvent[]>();
  for (const event of [...events].reverse()) {
    if (event.callId) {
      const steps = byCall.get(event.callId);
      if (steps) {
        steps.push(event);
        continue;
      }
      const created = [event];
      byCall.set(event.callId, created);
      rows.push({ key: event.callId, first: event, steps: created });
    } else {
      rows.push({ key: event.id, first: event, steps: [event] });
    }
  }
  return rows.reverse();
}

/**
 * The « Activité » page (issue #31): what the harness did, read from the audit log. Read-only:
 * filters, the steps of each call, the actions taken without asking, the log's integrity, export.
 */
export function SettingsActivitySection() {
  const { t, locale } = useTranslation();
  const [state, setState] = useState<AuditState | undefined>();
  const [events, setEvents] = useState<readonly AuditEvent[]>([]);
  const [period, setPeriod] = useState<Period>("week");
  const [kind, setKind] = useState<Kind>("all");
  const [sessionId, setSessionId] = useState("");
  const [open, setOpen] = useState<string | undefined>();
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());

  const query = useMemo<AuditQuery>(() => {
    const from = periodStart(period);
    return {
      ...(from ? { from } : {}),
      ...(kind === "all" ? {} : { type: kind }),
      ...(sessionId ? { sessionId } : {}),
      limit: 1000,
    };
  }, [period, kind, sessionId]);

  const refresh = useCallback(async () => {
    const next = await window.piApp?.getAuditState();
    setState(next);
    if (next?.enabled) setEvents((await window.piApp?.queryAudit(query)) ?? []);
  }, [query]);

  useEffect(() => {
    refresh().catch(console.error);
  }, [refresh]);

  useEffect(() => {
    window.piApp
      ?.getState()
      .then((app) => {
        const map = new Map<string, string>();
        for (const workspace of app.workspaces) {
          for (const session of workspace.sessions) map.set(session.id, session.title);
        }
        setTitles(map);
      })
      .catch(() => undefined);
  }, []);

  if (!state) return null;
  if (!state.enabled) {
    return (
      <SettingsGroup>
        <SettingsRow title={t("activity.disabled")} description={t("activity.disabledHint")} />
      </SettingsGroup>
    );
  }

  const rows = groupRows(events);
  const sessions = [...new Set(events.map((event) => event.sessionId).filter(Boolean))] as string[];
  const automatic = new Map<string, number>();
  for (const event of events) {
    if (event.type === "tool-call" && event.step === "started" && event.decidedBy === "automatic") {
      const key = event.sessionId ?? "";
      automatic.set(key, (automatic.get(key) ?? 0) + 1);
    }
  }
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" });
  const sessionLabel = (id: string | undefined) =>
    id ? (titles.get(id) ?? id.slice(0, 8)) : t("activity.noSession");

  return (
    <>
      <SettingsGroup title={t("activity.state")}>
        <SettingsRow
          title={state.integrity?.ok ? t("activity.integrityOk") : t("activity.integrityBroken")}
          description={
            state.integrity?.ok
              ? t("activity.integrityOkHint")
              : t("activity.integrityBrokenHint", { where: state.integrity?.brokenAt ?? "?" })
          }
        >
          <span
            className="tool-state"
            data-state={state.integrity?.ok ? "available" : "missing"}
            data-testid="audit-integrity"
          >
            {state.integrity?.ok ? t("activity.intact") : t("activity.altered")}
          </span>
        </SettingsRow>
        <SettingsRow
          title={t("activity.settings", { days: state.config?.retentionDays ?? 14 })}
          description={`${t(
            state.config?.content === "redacted"
              ? "activity.contentRedacted"
              : "activity.contentNone",
          )} ${t(
            state.config?.onWriteFailure === "fail-closed"
              ? "activity.failClosed"
              : "activity.bestEffort",
          )}`}
        />
        {state.writeFailed ? (
          <p className="settings-row__description vault-error" role="alert">
            {t("activity.writeFailed")}
          </p>
        ) : null}
      </SettingsGroup>

      <SettingsGroup title={t("activity.automatic")} description={t("activity.automaticHint")}>
        {automatic.size === 0 ? (
          <SettingsRow title={t("activity.none")} />
        ) : (
          [...automatic.entries()].map(([id, count]) => (
            <SettingsRow
              key={id}
              title={sessionLabel(id)}
              description={t("activity.automaticCount", { count })}
            />
          ))
        )}
      </SettingsGroup>

      <SettingsGroup title={t("activity.events")}>
        <div className="settings-row activity-filters">
          <select
            aria-label={t("activity.filter.period")}
            className="settings-search activity-filters__select"
            value={period}
            onChange={(event) => setPeriod(event.target.value as Period)}
          >
            {PERIODS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.label)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("activity.filter.kind")}
            className="settings-search activity-filters__select"
            value={kind}
            onChange={(event) => setKind(event.target.value as Kind)}
          >
            {KINDS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.label)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("activity.filter.session")}
            className="settings-search activity-filters__select"
            value={sessionId}
            onChange={(event) => setSessionId(event.target.value)}
          >
            <option value="">{t("activity.filter.allSessions")}</option>
            {sessions.map((id) => (
              <option key={id} value={id}>
                {sessionLabel(id)}
              </option>
            ))}
          </select>
          <span className="activity-filters__spacer" />
          {(["csv", "jsonl"] as const).map((format) => (
            <button
              key={format}
              className="button button--secondary"
              type="button"
              onClick={() => {
                window.piApp?.exportAudit(query, format).catch(console.error);
              }}
            >
              {t("activity.export", { format: format.toUpperCase() })}
            </button>
          ))}
        </div>
        {rows.length === 0 ? (
          <SettingsRow title={t("activity.none")} />
        ) : (
          rows.map((row) => {
            const last = row.steps.at(-1)!;
            const label = t(TYPE_LABELS[row.first.type] ?? "activity.kind.all");
            const what = [row.first.tool, row.first.target].filter(Boolean).join(" · ");
            const outcome =
              last.success === false || row.first.decision === "denied"
                ? t("activity.failedOrDenied")
                : last.success === true || row.first.decision === "allowed"
                  ? t("activity.done")
                  : "";
            return (
              <div key={row.key} className="activity-row" data-testid="activity-row">
                <button
                  aria-expanded={open === row.key}
                  className="activity-row__summary"
                  type="button"
                  onClick={() => setOpen(open === row.key ? undefined : row.key)}
                >
                  <span className="activity-row__time">{time.format(new Date(row.first.at))}</span>
                  <span className="activity-row__kind">{label}</span>
                  <span className="activity-row__what">{what || row.first.detail || ""}</span>
                  <span className="activity-row__outcome">{outcome}</span>
                </button>
                {open === row.key ? (
                  <dl className="activity-row__steps">
                    {row.steps.map((step) => (
                      <div key={step.id}>
                        <dt>{`${time.format(new Date(step.at))} · ${
                          step.step && STEP_LABELS[step.step]
                            ? t(STEP_LABELS[step.step]!)
                            : t(TYPE_LABELS[step.type] ?? "activity.kind.all")
                        }`}</dt>
                        <dd>
                          {[
                            sessionLabel(step.sessionId),
                            step.decision
                              ? t(
                                  step.decision === "allowed"
                                    ? "activity.allowed"
                                    : "activity.denied",
                                )
                              : undefined,
                            step.decidedBy
                              ? t(DECIDER_LABELS[step.decidedBy] ?? "activity.by.automatic")
                              : undefined,
                            step.durationMs !== undefined ? `${step.durationMs} ms` : undefined,
                            step.detail,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
            );
          })
        )}
      </SettingsGroup>
    </>
  );
}
