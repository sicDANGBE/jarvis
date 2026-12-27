import { useEffect, useId, useState, type ReactNode } from "react";

import {
  assistantThinkingLevels,
  type AssistantDefinition,
  type AssistantTrialResult,
  type AssistantVersionInfo,
} from "../../../contracts/assistants";
import { useTranslation } from "../../i18n";
import { ConfigChipList } from "../settings/app-config-fields";
import { SettingsSelect } from "../settings/settings-controls";
import { SettingsGroup } from "../settings/settings-utils";
import {
  assistantToForm,
  formToAssistant,
  idFromName,
  MAX_TRIALS,
  type AssistantForm,
} from "./assistant-form";

/** Tools offered as suggestions; any tool name can be typed. */
const TOOL_SUGGESTIONS = [
  "read",
  "grep",
  "find",
  "ls",
  "write",
  "edit",
  "bash",
  "host_command",
  "start_watch",
  "list_watches",
  "stop_watch",
  "office_open",
  "office_read",
  "office_run",
  "office_export",
  "office_convert",
  "browser_open",
  "drawio_open",
  "drawio_export",
  "mail_search",
  "mail_read",
  "mail_draft",
  "mail_send",
  "calendar_events",
  "calendar_propose",
];

function errorMessage(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(reason);
}

type TrialCell = AssistantTrialResult | "running" | undefined;

/**
 * The workshop's editor (A3, issue #94): both sheets in plain fields, the test set tried side by
 * side with the saved version, the versions kept, and a save that always makes a new version.
 */
export function AssistantEditor({
  initial,
  isNew,
  saved,
  onSaved,
  onClose,
}: {
  readonly initial: AssistantForm;
  /** A new assistant: its id can still be chosen. */
  readonly isNew: boolean;
  /** The version in service, to compare trials with; absent for a new assistant. */
  readonly saved?: AssistantDefinition;
  readonly onSaved: (assistant: AssistantDefinition) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<AssistantForm>(initial);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [trialResults, setTrialResults] = useState<
    readonly { readonly current: TrialCell; readonly saved: TrialCell }[]
  >([]);
  const [history, setHistory] = useState<readonly AssistantVersionInfo[]>([]);
  const update = (patch: Partial<AssistantForm>) =>
    setForm((previous) => ({ ...previous, ...patch }));

  const historyId = isNew ? undefined : initial.id;
  useEffect(() => {
    if (!historyId) return;
    window.piApp
      ?.getAssistantHistory(historyId)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [historyId, saved?.version]);

  const save = () => {
    setBusy(true);
    setError(undefined);
    window.piApp
      ?.saveAssistant(formToAssistant(form))
      .then(onSaved)
      .catch((reason: unknown) => setError(errorMessage(reason)))
      .finally(() => setBusy(false));
  };

  const restore = (version: number) => {
    if (!historyId) return;
    setError(undefined);
    window.piApp
      ?.restoreAssistantVersion(historyId, version)
      .then((restored) => {
        setForm(assistantToForm(restored));
        onSaved(restored);
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
  };

  const trials = form.trials.filter((trial) => trial.request.trim());
  const runTrials = () => {
    const api = window.piApp;
    if (!api || trials.length === 0) return;
    setError(undefined);
    const definition = formToAssistant(form);
    setTrialResults(
      trials.map(() => ({ current: "running", saved: saved ? "running" : undefined })),
    );
    const setCell = (index: number, column: "current" | "saved", value: TrialCell) =>
      setTrialResults((previous) =>
        previous.map((row, i) => (i === index ? { ...row, [column]: value } : row)),
      );
    const fill = (raw: unknown, request: string, index: number, column: "current" | "saved") => {
      api.runAssistantTrial(raw, request).then(
        (result) => setCell(index, column, result),
        (reason: unknown) => setCell(index, column, { text: "", error: errorMessage(reason) }),
      );
    };
    trials.forEach((trial, index) => {
      fill(definition, trial.request, index, "current");
      if (saved) fill(saved, trial.request, index, "saved");
    });
  };

  return (
    <div className="assistant-editor" data-testid="assistant-editor">
      <SettingsGroup
        title={
          isNew
            ? t("assistants.editor.newTitle")
            : t("assistants.editor.title", { name: form.nameFr })
        }
        description={t("assistants.editor.business")}
      >
        <div className="assistant-editor__fields">
          <div className="assistant-editor__pair">
            <Field label={t("assistants.field.name")}>
              {(id) => (
                <input
                  className="settings-text-input"
                  id={id}
                  value={form.nameFr}
                  onChange={(event) => {
                    const nameFr = event.currentTarget.value;
                    update(
                      isNew && form.id === idFromName(form.nameFr)
                        ? { nameFr, id: idFromName(nameFr) }
                        : { nameFr },
                    );
                  }}
                />
              )}
            </Field>
            <Field label={t("assistants.field.icon")}>
              {(id) => (
                <input
                  className="settings-text-input"
                  id={id}
                  maxLength={8}
                  value={form.icon}
                  onChange={(event) => update({ icon: event.currentTarget.value })}
                />
              )}
            </Field>
          </div>
          <Field label={t("assistants.field.id")} help={t("assistants.field.idHelp")}>
            {(id, describedBy) => (
              <input
                aria-describedby={describedBy}
                className="settings-text-input"
                disabled={!isNew}
                id={id}
                value={form.id}
                onChange={(event) => update({ id: event.currentTarget.value })}
              />
            )}
          </Field>
          <TextField
            label={t("assistants.field.reason")}
            help={t("assistants.field.reasonHelp")}
            value={form.reasonFr}
            onChange={(reasonFr) => update({ reasonFr })}
          />
          <TextField
            label={t("assistants.field.mission")}
            value={form.mission}
            onChange={(mission) => update({ mission })}
            rows={2}
          />
          <TextField
            label={t("assistants.field.whenToCall")}
            help={t("assistants.field.linesHelp")}
            value={form.whenToCall}
            onChange={(whenToCall) => update({ whenToCall })}
            rows={4}
          />
          <TextField
            label={t("assistants.field.outOfScope")}
            help={t("assistants.field.linesHelp")}
            value={form.outOfScope}
            onChange={(outOfScope) => update({ outOfScope })}
            rows={3}
          />
          <TextField
            label={t("assistants.field.instructions")}
            value={form.instructions}
            onChange={(instructions) => update({ instructions })}
            rows={8}
          />
          <TextField
            label={t("assistants.field.deliverables")}
            help={t("assistants.field.linesHelp")}
            value={form.deliverables}
            onChange={(deliverables) => update({ deliverables })}
            rows={3}
          />
          <TextField
            label={t("assistants.field.tone")}
            value={form.tone}
            onChange={(tone) => update({ tone })}
          />
          <TextField
            label={t("assistants.field.successCriteria")}
            help={t("assistants.field.linesHelp")}
            value={form.successCriteria}
            onChange={(successCriteria) => update({ successCriteria })}
            rows={3}
          />
          <details className="assistant-editor__english">
            <summary>{t("assistants.field.english")}</summary>
            <TextField
              label={t("assistants.field.nameEn")}
              value={form.nameEn}
              onChange={(nameEn) => update({ nameEn })}
            />
            <TextField
              label={t("assistants.field.reasonEn")}
              value={form.reasonEn}
              onChange={(reasonEn) => update({ reasonEn })}
            />
          </details>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t("assistants.editor.technical")}
        description={t("assistants.editor.technicalHelp")}
      >
        <div className="assistant-editor__fields">
          <Field label={t("assistants.field.tools")} help={t("assistants.field.toolsHelp")}>
            {() => (
              <ConfigChipList
                label={t("assistants.field.tools")}
                placeholder={t("assistants.field.toolsPlaceholder")}
                suggestions={TOOL_SUGGESTIONS}
                values={form.tools}
                onChange={(tools) => update({ tools })}
              />
            )}
          </Field>
          <div className="assistant-editor__pair">
            <TextField
              label={t("assistants.field.model")}
              help={t("assistants.field.modelHelp")}
              value={form.model}
              onChange={(model) => update({ model })}
            />
            <Field label={t("assistants.field.thinking")}>
              {() => (
                <SettingsSelect
                  label={t("assistants.field.thinking")}
                  value={form.thinking}
                  options={[
                    { value: "", label: t("assistants.field.thinkingDefault") },
                    ...assistantThinkingLevels.map((level) => ({ value: level, label: level })),
                  ]}
                  onChange={(thinking) => update({ thinking })}
                />
              )}
            </Field>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t("assistants.editor.limits")}
        description={t("assistants.editor.limitsHelp")}
      >
        <div className="assistant-editor__fields">
          <Field label={t("assistants.field.folders")} help={t("assistants.field.foldersHelp")}>
            {() => (
              <ConfigChipList
                label={t("assistants.field.folders")}
                placeholder={t("assistants.field.foldersPlaceholder")}
                values={form.folders}
                onChange={(folders) => update({ folders })}
              />
            )}
          </Field>
          <Field label={t("assistants.field.network")} help={t("assistants.field.networkHelp")}>
            {() => (
              <ConfigChipList
                label={t("assistants.field.network")}
                placeholder={t("assistants.field.networkPlaceholder")}
                values={form.network}
                onChange={(network) => update({ network })}
              />
            )}
          </Field>
          <div className="assistant-editor__budget">
            <TextField
              label={t("assistants.field.turnTokens")}
              help={t("assistants.field.turnTokensHelp")}
              value={form.turnTokens}
              onChange={(turnTokens) => update({ turnTokens })}
            />
            <TextField
              label={t("assistants.field.turnCost")}
              help={t("assistants.field.turnCostHelp")}
              value={form.turnCost}
              onChange={(turnCost) => update({ turnCost })}
            />
            <TextField
              label={t("assistants.field.conversationCost")}
              help={t("assistants.field.conversationCostHelp")}
              value={form.conversationCost}
              onChange={(conversationCost) => update({ conversationCost })}
            />
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t("assistants.editor.trials")}
        description={t("assistants.editor.trialsHelp")}
      >
        <div className="assistant-editor__fields">
          {form.trials.map((trial, index) => (
            <div className="assistant-trial" data-testid="assistant-trial" key={index}>
              <TextField
                label={t("assistants.trial.request", { n: index + 1 })}
                value={trial.request}
                onChange={(request) =>
                  update({
                    trials: form.trials.map((row, i) => (i === index ? { ...row, request } : row)),
                  })
                }
                rows={2}
              />
              <TextField
                label={t("assistants.trial.expected")}
                value={trial.expected}
                onChange={(expected) =>
                  update({
                    trials: form.trials.map((row, i) => (i === index ? { ...row, expected } : row)),
                  })
                }
                rows={2}
              />
              <button
                className="button button--secondary assistant-trial__remove"
                type="button"
                onClick={() => {
                  update({ trials: form.trials.filter((_, i) => i !== index) });
                  setTrialResults([]);
                }}
              >
                {t("assistants.trial.remove")}
              </button>
            </div>
          ))}
          <div className="assistant-editor__actions">
            <button
              className="button button--secondary"
              disabled={form.trials.length >= MAX_TRIALS}
              type="button"
              onClick={() => update({ trials: [...form.trials, { request: "", expected: "" }] })}
            >
              {t("assistants.trial.add")}
            </button>
            <button
              className="button button--secondary"
              data-testid="assistant-run-trials"
              disabled={trials.length === 0}
              type="button"
              onClick={runTrials}
            >
              {t("assistants.trial.run")}
            </button>
          </div>
          {trialResults.length > 0 ? (
            <div className="assistant-trial-results" data-testid="assistant-trial-results">
              {trialResults.map((row, index) => (
                <div className="assistant-trial-results__row" key={index}>
                  <p className="assistant-trial-results__request">{trials[index]?.request}</p>
                  {trials[index]?.expected ? (
                    <p className="assistant-trial-results__expected">
                      {t("assistants.trial.expectedShort", { text: trials[index]?.expected ?? "" })}
                    </p>
                  ) : null}
                  <div className="assistant-trial-results__columns">
                    <TrialColumn title={t("assistants.trial.thisVersion")} cell={row.current} />
                    {saved ? (
                      <TrialColumn
                        title={t("assistants.trial.savedVersion", { version: saved.version })}
                        cell={row.saved}
                      />
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </SettingsGroup>

      {history.length > 0 ? (
        <SettingsGroup
          title={t("assistants.editor.history")}
          description={t("assistants.editor.historyHelp")}
        >
          <ul className="assistant-history" data-testid="assistant-history">
            {history.map((entry) => (
              <li className="assistant-history__row" key={entry.version}>
                <span>
                  {t("assistants.version", { version: entry.version })} ·{" "}
                  {new Date(entry.savedAt).toLocaleString()}
                </span>
                {entry.version === saved?.version ? (
                  <span className="assistant-history__current">
                    {t("assistants.history.current")}
                  </span>
                ) : (
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => restore(entry.version)}
                  >
                    {t("assistants.history.restore")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </SettingsGroup>
      ) : null}

      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="assistant-editor__actions assistant-editor__actions--end">
        <button className="button button--secondary" type="button" onClick={onClose}>
          {t("assistants.editor.close")}
        </button>
        <button
          className="button button--primary"
          data-testid="assistant-save"
          disabled={busy}
          type="button"
          onClick={save}
        >
          {t("assistants.editor.save")}
        </button>
      </div>
    </div>
  );
}

function TrialColumn({ title, cell }: { readonly title: string; readonly cell: TrialCell }) {
  const { t } = useTranslation();
  return (
    <div className="assistant-trial-results__column">
      <span className="assistant-trial-results__title">{title}</span>
      {cell === "running" ? (
        <span className="assistant-trial-results__pending">{t("assistants.trial.running")}</span>
      ) : cell?.error ? (
        <span className="assistant-trial-results__error">{cell.error}</span>
      ) : (
        <p className="assistant-trial-results__answer">{cell?.text}</p>
      )}
    </div>
  );
}

function Field({
  label,
  help,
  children,
}: {
  readonly label: string;
  readonly help?: string;
  readonly children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const helpId = `${id}-help`;
  return (
    <div className="assistant-field">
      <label htmlFor={id}>{label}</label>
      {children(id, help ? helpId : undefined)}
      {help ? (
        <span className="assistant-field__help" id={helpId}>
          {help}
        </span>
      ) : null}
    </div>
  );
}

function TextField({
  label,
  help,
  value,
  rows,
  onChange,
}: {
  readonly label: string;
  readonly help?: string;
  readonly value: string;
  readonly rows?: number;
  readonly onChange: (value: string) => void;
}) {
  return (
    <Field label={label} {...(help ? { help } : {})}>
      {(id, describedBy) =>
        rows ? (
          <textarea
            aria-describedby={describedBy}
            className="settings-text-input assistant-field__text"
            id={id}
            rows={rows}
            value={value}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        ) : (
          <input
            aria-describedby={describedBy}
            className="settings-text-input"
            id={id}
            value={value}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        )
      }
    </Field>
  );
}
