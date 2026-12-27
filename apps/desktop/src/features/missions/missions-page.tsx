import { useEffect, useState } from "react";

import type { AssistantSummary } from "../../../contracts/assistants";
import {
  missionStats,
  type MissionDefinition,
  type MissionRun,
  type MissionRunCause,
} from "../../../contracts/missions";
import { localizedText } from "../../../contracts/packages";
import { formatScheduledTaskRecurrence } from "../../../contracts/scheduled-tasks";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup, SettingsRow } from "../settings/settings-utils";
import { MissionEditor } from "./mission-editor";
import { emptyMissionForm, missionToForm, type MissionForm } from "./mission-form";
import {
  awaitsReaction,
  MissionReactions,
  missionErrorMessage,
  REACTION_KEYS,
  useMissions,
} from "./mission-reactions";
import { RunLessons } from "../notebooks/notebook";

const CAUSE_KEYS: Record<MissionRunCause, MessageKey> = {
  schedule: "missions.cause.schedule",
  folder: "missions.cause.folder",
  manual: "missions.cause.manual",
  redo: "missions.cause.redo",
  cron: "missions.cause.cron",
  mcp: "missions.cause.mcp",
};

const STATUS_KEYS: Record<MissionRun["status"], MessageKey> = {
  running: "missions.status.running",
  done: "missions.status.done",
  failed: "missions.status.failed",
};

type View =
  | { readonly kind: "list" }
  | { readonly kind: "edit"; readonly form: MissionForm; readonly id?: string }
  | { readonly kind: "dashboard"; readonly id: string };

/**
 * Settings › Missions (A4, issue #95): regular work handed to assistants, its runs, the reactions
 * to their reports and the dashboard. Everything is computed and kept on this computer.
 */
export function MissionsPage({
  folders,
  onOpenThread,
}: {
  readonly folders: readonly { readonly id: string; readonly name: string }[];
  readonly onOpenThread?: (target: { workspaceId: string; sessionId: string }) => void;
}) {
  const { t, locale } = useTranslation();
  const { state, reload, error: loadError } = useMissions();
  const [assistants, setAssistants] = useState<readonly AssistantSummary[]>([]);
  const [view, setView] = useState<View>({ kind: "list" });
  const [notice, setNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    window.piApp
      ?.getAssistants()
      .then((catalog) => setAssistants(catalog.assistants))
      .catch(() => setAssistants([]));
  }, []);

  const act = (action: () => Promise<unknown> | undefined, done?: string) => {
    setError(undefined);
    setNotice(undefined);
    void Promise.resolve(action())
      .then(() => {
        if (done) setNotice(done);
        reload();
      })
      .catch((reason: unknown) => setError(missionErrorMessage(reason)));
  };

  const assistantName = (id: string | undefined) => {
    if (!id) return "Jarvis";
    const assistant = assistants.find((entry) => entry.id === id);
    return assistant ? localizedText(assistant.name, locale) : id;
  };
  const folderName = (id: string) => folders.find((folder) => folder.id === id)?.name ?? id;
  const triggerText = (mission: MissionDefinition) => {
    const trigger = mission.trigger;
    if (trigger.kind === "manual") return t("missions.trigger.manual");
    if (trigger.kind === "folder") return t("missions.summary.folder", { path: trigger.path });
    if (trigger.kind === "cron")
      return t("missions.summary.cron", { expression: trigger.expression });
    if (trigger.kind === "mcp") {
      return t("missions.summary.mcp", {
        server: trigger.server,
        tool: trigger.tool,
        n: trigger.everyMinutes,
      });
    }
    return formatScheduledTaskRecurrence(trigger.schedule);
  };
  const money = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 4,
    }).format(value);
  const duration = (ms: number) =>
    ms < 60_000
      ? t("missions.duration.seconds", { n: Math.round(ms / 1000) })
      : t("missions.duration.minutes", { n: Math.round(ms / 60_000) });
  const date = (iso: string) =>
    new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });

  const messages = (
    <>
      {notice ? (
        <p className="app-config-message" role="status">
          {notice}
        </p>
      ) : null}
      {error || loadError ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error ?? loadError}
        </p>
      ) : null}
    </>
  );

  if (view.kind === "edit") {
    return (
      <>
        {messages}
        <MissionEditor
          initial={view.form}
          {...(view.id ? { missionId: view.id } : {})}
          folders={folders}
          assistants={assistants}
          onClose={() => setView({ kind: "list" })}
          onSaved={(mission) => {
            setNotice(t("missions.saved", { title: mission.title }));
            setView({ kind: "dashboard", id: mission.id });
            reload();
          }}
        />
      </>
    );
  }

  const missions = state?.missions ?? [];
  const runsOf = (id: string) => (state?.runs ?? []).filter((run) => run.missionId === id);
  const runNow = (mission: MissionDefinition) =>
    act(
      () => window.piApp?.runMission(mission.id),
      t("missions.started", { title: mission.title }),
    );

  if (view.kind === "dashboard") {
    const mission = missions.find((entry) => entry.id === view.id);
    if (!mission) {
      return (
        <>
          {messages}
          <button
            className="button button--secondary"
            type="button"
            onClick={() => setView({ kind: "list" })}
          >
            {t("missions.back")}
          </button>
        </>
      );
    }
    const runs = runsOf(mission.id);
    const stats = missionStats(runs);
    return (
      <div className="mission-dashboard" data-testid="mission-dashboard">
        {messages}
        <SettingsGroup
          title={mission.title}
          description={`${triggerText(mission)} · ${folderName(mission.workspaceId)}${mission.nextRunAt ? ` · ${t("missions.next", { date: date(mission.nextRunAt) })}` : ""}`}
        >
          {mission.lastPollError ? (
            <p className="app-config-message app-config-message--error" role="alert">
              {t("missions.pollError", { error: mission.lastPollError })}
            </p>
          ) : null}
          <div className="mission-dashboard__tiles" data-testid="mission-stats">
            <Tile label={t("missions.stats.runs")} value={String(stats.runs)} />
            <Tile
              label={t("missions.stats.validation")}
              value={
                stats.validationRate === undefined
                  ? "—"
                  : `${Math.round(stats.validationRate * 100)} %`
              }
              help={t("missions.stats.validationHelp", {
                validated: stats.validated,
                reacted: stats.reacted,
              })}
            />
            <Tile label={t("missions.stats.cost")} value={money(stats.costUsd)} />
            <Tile
              label={t("missions.stats.duration")}
              value={
                stats.averageDurationMs === undefined ? "—" : duration(stats.averageDurationMs)
              }
            />
          </div>
          <div className="settings-row assistant-workshop__actions">
            <button
              className="button button--primary"
              type="button"
              data-testid="mission-run-now"
              onClick={() => runNow(mission)}
            >
              {t("missions.runNow")}
            </button>
            <button
              className="button button--secondary"
              type="button"
              onClick={() =>
                setView({ kind: "edit", id: mission.id, form: missionToForm(mission) })
              }
            >
              {t("missions.edit")}
            </button>
            <button
              className="button button--secondary"
              type="button"
              onClick={() => setView({ kind: "list" })}
            >
              {t("missions.back")}
            </button>
          </div>
          <p className="mission-dashboard__local">{t("missions.local")}</p>
        </SettingsGroup>

        <SettingsGroup title={t("missions.chain.title")}>
          <ol className="mission-dashboard__chain">
            {mission.steps.map((step, index) => (
              <li key={index}>
                <strong>{assistantName(step.assistantId)}</strong> — {step.instruction}
              </li>
            ))}
          </ol>
          {mission.deliverable ? (
            <p className="mission-dashboard__line">
              {t("missions.deliverableLine", { text: mission.deliverable })}
            </p>
          ) : null}
          {mission.rules.length > 0 ? (
            <div className="mission-dashboard__line" data-testid="mission-rules">
              {t("missions.rules.title")}
              <ul>
                {mission.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </SettingsGroup>

        <SettingsGroup
          title={t("missions.runs.title")}
          description={t("missions.runs.description")}
        >
          {runs.length === 0 ? (
            <p className="mission-dashboard__line">{t("missions.runs.empty")}</p>
          ) : null}
          {[...runs].reverse().map((run) => (
            <div className="mission-run" key={run.id} data-testid={`mission-run-${run.id}`}>
              <div className="mission-run__head">
                <span>
                  {date(run.firedAt)} · {t(CAUSE_KEYS[run.cause])} · {t(STATUS_KEYS[run.status])}
                  {run.finishedAt
                    ? ` · ${duration(Date.parse(run.finishedAt) - Date.parse(run.firedAt))}`
                    : ""}
                  {run.costUsd !== undefined ? ` · ${money(run.costUsd)}` : ""}
                  {run.reaction ? ` · ${t(REACTION_KEYS[run.reaction.kind])}` : ""}
                </span>
                {run.sessionId && onOpenThread ? (
                  <button
                    className="button button--ghost"
                    type="button"
                    onClick={() =>
                      onOpenThread({ workspaceId: run.workspaceId, sessionId: run.sessionId! })
                    }
                  >
                    {t("missions.runs.open")}
                  </button>
                ) : null}
              </div>
              {run.file ? (
                <p className="mission-run__line">{t("missions.runs.file", { file: run.file })}</p>
              ) : null}
              {run.event ? (
                <p className="mission-run__line mission-run__line--event">
                  {t("missions.runs.event", { event: run.event.slice(0, 200) })}
                </p>
              ) : null}
              {run.redoNote ? (
                <p className="mission-run__line">
                  {t("missions.runs.redo", { note: run.redoNote })}
                </p>
              ) : null}
              {run.error ? (
                <p className="mission-run__line mission-run__line--error">{run.error}</p>
              ) : null}
              {run.report ? (
                <details className="mission-run__report" open={awaitsReaction(run)}>
                  <summary>{t("missions.runs.report")}</summary>
                  <div className="mission-run__text">{run.report}</div>
                </details>
              ) : null}
              {run.reaction?.note ? (
                <p className="mission-run__line">
                  {t("missions.runs.note", { note: run.reaction.note })}
                </p>
              ) : null}
              {awaitsReaction(run) ? <MissionReactions run={run} onReacted={reload} /> : null}
              <RunLessons runId={run.id} />
            </div>
          ))}
        </SettingsGroup>
      </div>
    );
  }

  return (
    <>
      <SettingsGroup title={t("missions.title")} description={t("missions.description")}>
        <div className="settings-row assistant-workshop__actions">
          <button
            className="button button--primary"
            data-testid="mission-new"
            type="button"
            disabled={folders.length === 0}
            onClick={() => setView({ kind: "edit", form: emptyMissionForm(folders[0]?.id ?? "") })}
          >
            {t("missions.new")}
          </button>
        </div>
        {folders.length === 0 ? (
          <p className="mission-dashboard__line">{t("missions.noFolder")}</p>
        ) : null}
        <p className="mission-dashboard__line">{t("missions.whileOpen")}</p>
        {messages}
      </SettingsGroup>

      {missions.length > 0 ? (
        <SettingsGroup title={t("missions.list.title")}>
          {missions.map((mission) => {
            const stats = missionStats(runsOf(mission.id));
            const chain = mission.steps.map((step) => assistantName(step.assistantId)).join(" → ");
            const rate =
              stats.validationRate === undefined
                ? ""
                : ` · ${t("missions.list.rate", { rate: Math.round(stats.validationRate * 100) })}`;
            return (
              <SettingsRow
                key={mission.id}
                title={`${mission.title}${mission.status === "paused" ? ` (${t("missions.paused")})` : ""}`}
                description={`${triggerText(mission)} · ${chain} · ${t("missions.list.runs", { n: stats.runs })}${rate}`}
              >
                <div className="settings-row__actions" data-testid={`mission-row-${mission.id}`}>
                  <button
                    className="button button--primary"
                    type="button"
                    onClick={() => runNow(mission)}
                  >
                    {t("missions.runNow")}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => setView({ kind: "dashboard", id: mission.id })}
                  >
                    {t("missions.open")}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() =>
                      act(() =>
                        window.piApp?.setMissionStatus(
                          mission.id,
                          mission.status === "active" ? "paused" : "active",
                        ),
                      )
                    }
                  >
                    {mission.status === "active" ? t("missions.pause") : t("missions.resume")}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => {
                      if (!window.confirm(t("missions.removeConfirm", { title: mission.title })))
                        return;
                      act(() => window.piApp?.removeMission(mission.id));
                    }}
                  >
                    {t("missions.remove")}
                  </button>
                </div>
              </SettingsRow>
            );
          })}
        </SettingsGroup>
      ) : null}
    </>
  );
}

function Tile({
  label,
  value,
  help,
}: {
  readonly label: string;
  readonly value: string;
  readonly help?: string;
}) {
  return (
    <div className="mission-tile" title={help}>
      <span className="mission-tile__value">{value}</span>
      <span className="mission-tile__label">{label}</span>
    </div>
  );
}
