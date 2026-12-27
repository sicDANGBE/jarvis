import { useId, useState, type ReactNode } from "react";

import type { AssistantSummary } from "../../../contracts/assistants";
import { MAX_MISSION_STEPS, type MissionDefinition } from "../../../contracts/missions";
import { localizedText } from "../../../contracts/packages";
import { WEEKDAY_NAMES, type Weekday } from "../../../contracts/scheduled-tasks";
import { useTranslation, type MessageKey } from "../../i18n";
import { SettingsGroup } from "../settings/settings-utils";
import {
  formToMission,
  MissionFormError,
  type MissionActionChoice,
  type MissionForm,
  type MissionTriggerChoice,
} from "./mission-form";
import { missionErrorMessage } from "./mission-reactions";

const TRIGGER_KEYS: Record<MissionTriggerChoice, MessageKey> = {
  manual: "missions.trigger.manual",
  daily: "missions.trigger.daily",
  weekly: "missions.trigger.weekly",
  interval: "missions.trigger.interval",
  cron: "missions.trigger.cron",
  folder: "missions.trigger.folder",
  mcp: "missions.trigger.mcp",
};

const ACTION_KEYS: Record<MissionActionChoice, MessageKey> = {
  prompt: "missions.action.prompt",
  script: "missions.action.script",
  command: "missions.action.command",
};

const DAY_KEYS: readonly MessageKey[] = [
  "missions.day.sun",
  "missions.day.mon",
  "missions.day.tue",
  "missions.day.wed",
  "missions.day.thu",
  "missions.day.fri",
  "missions.day.sat",
];

export function MissionField({
  label,
  help,
  children,
}: {
  readonly label: string;
  readonly help?: string;
  readonly children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="assistant-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {help ? <span className="assistant-field__help">{help}</span> : null}
    </div>
  );
}

/** Creates or edits a mission (A4, issue #95). The main process validates what is saved. */
export function MissionEditor({
  initial,
  missionId,
  folders,
  assistants,
  onClose,
  onSaved,
}: {
  readonly initial: MissionForm;
  readonly missionId?: string;
  readonly folders: readonly { readonly id: string; readonly name: string }[];
  readonly assistants: readonly AssistantSummary[];
  readonly onClose: () => void;
  readonly onSaved: (mission: MissionDefinition) => void;
}) {
  const { t, locale } = useTranslation();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const update = (patch: Partial<MissionForm>) => setForm((current) => ({ ...current, ...patch }));
  const setStep = (index: number, patch: Partial<MissionForm["steps"][number]>) =>
    update({
      steps: form.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)),
    });
  const toggleDay = (day: Weekday) =>
    update({
      days: form.days.includes(day)
        ? form.days.filter((entry) => entry !== day)
        : [...form.days, day].sort((a, b) => a - b),
    });

  const save = () => {
    setError(undefined);
    let mission;
    try {
      mission = formToMission(form);
    } catch (reason) {
      if (!(reason instanceof MissionFormError)) throw reason;
      setError(t("missions.field.mcpArgumentsInvalid"));
      return;
    }
    setBusy(true);
    window.piApp
      ?.saveMission(missionId ?? null, mission)
      .then(onSaved)
      .finally(() => setBusy(false))
      .catch((reason: unknown) => setError(missionErrorMessage(reason)));
  };

  return (
    <div className="mission-editor" data-testid="mission-editor">
      <SettingsGroup
        title={
          missionId
            ? t("missions.editor.title", { title: initial.title })
            : t("missions.editor.newTitle")
        }
        description={t("missions.editor.description")}
      >
        <div className="assistant-editor__fields">
          <MissionField label={t("missions.field.title")}>
            {(id) => (
              <input
                className="settings-text-input"
                id={id}
                value={form.title}
                maxLength={120}
                onChange={(event) => update({ title: event.target.value })}
              />
            )}
          </MissionField>
          <MissionField label={t("missions.field.folder")} help={t("missions.field.folderHelp")}>
            {(id) => (
              <select
                className="settings-text-input"
                id={id}
                value={form.workspaceId}
                onChange={(event) => update({ workspaceId: event.target.value })}
              >
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            )}
          </MissionField>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("missions.editor.when")} description={t("missions.editor.whenHelp")}>
        <div className="assistant-editor__fields">
          <MissionField label={t("missions.field.trigger")}>
            {(id) => (
              <select
                className="settings-text-input"
                id={id}
                value={form.trigger}
                onChange={(event) =>
                  update({ trigger: event.target.value as MissionTriggerChoice })
                }
              >
                {(Object.keys(TRIGGER_KEYS) as MissionTriggerChoice[]).map((choice) => (
                  <option key={choice} value={choice}>
                    {t(TRIGGER_KEYS[choice])}
                  </option>
                ))}
              </select>
            )}
          </MissionField>
          {form.trigger === "daily" || form.trigger === "weekly" ? (
            <MissionField label={t("missions.field.time")}>
              {(id) => (
                <input
                  className="settings-text-input"
                  id={id}
                  type="time"
                  value={form.time}
                  onChange={(event) => update({ time: event.target.value })}
                />
              )}
            </MissionField>
          ) : null}
          {form.trigger === "weekly" ? (
            <fieldset className="mission-editor__days">
              <legend>{t("missions.field.days")}</legend>
              {WEEKDAY_NAMES.map((_name, index) => (
                <label key={index}>
                  <input
                    type="checkbox"
                    checked={form.days.includes(index as Weekday)}
                    onChange={() => toggleDay(index as Weekday)}
                  />
                  {t(DAY_KEYS[index]!)}
                </label>
              ))}
            </fieldset>
          ) : null}
          {form.trigger === "interval" ? (
            <MissionField label={t("missions.field.everyMinutes")}>
              {(id) => (
                <input
                  className="settings-text-input"
                  id={id}
                  type="number"
                  min={1}
                  value={form.everyMinutes}
                  onChange={(event) => update({ everyMinutes: event.target.value })}
                />
              )}
            </MissionField>
          ) : null}
          {form.trigger === "cron" ? (
            <MissionField label={t("missions.field.cron")} help={t("missions.field.cronHelp")}>
              {(id) => (
                <input
                  className="settings-text-input"
                  id={id}
                  value={form.cron}
                  spellCheck={false}
                  onChange={(event) => update({ cron: event.target.value })}
                />
              )}
            </MissionField>
          ) : null}
          {form.trigger === "mcp" ? (
            <>
              <MissionField
                label={t("missions.field.mcpServer")}
                help={t("missions.field.mcpServerHelp")}
              >
                {(id) => (
                  <input
                    className="settings-text-input"
                    id={id}
                    value={form.mcpServer}
                    spellCheck={false}
                    onChange={(event) => update({ mcpServer: event.target.value })}
                  />
                )}
              </MissionField>
              <MissionField label={t("missions.field.mcpTool")}>
                {(id) => (
                  <input
                    className="settings-text-input"
                    id={id}
                    value={form.mcpTool}
                    spellCheck={false}
                    onChange={(event) => update({ mcpTool: event.target.value })}
                  />
                )}
              </MissionField>
              <MissionField
                label={t("missions.field.mcpArguments")}
                help={t("missions.field.mcpArgumentsHelp")}
              >
                {(id) => (
                  <input
                    className="settings-text-input"
                    id={id}
                    value={form.mcpArguments}
                    spellCheck={false}
                    placeholder="{}"
                    onChange={(event) => update({ mcpArguments: event.target.value })}
                  />
                )}
              </MissionField>
              <MissionField
                label={t("missions.field.mcpEvery")}
                help={t("missions.field.mcpEveryHelp")}
              >
                {(id) => (
                  <input
                    className="settings-text-input"
                    id={id}
                    type="number"
                    min={1}
                    value={form.mcpEveryMinutes}
                    onChange={(event) => update({ mcpEveryMinutes: event.target.value })}
                  />
                )}
              </MissionField>
            </>
          ) : null}
          {form.trigger === "folder" ? (
            <MissionField
              label={t("missions.field.watched")}
              help={t("missions.field.watchedHelp")}
            >
              {(id) => (
                <div className="mission-editor__folder">
                  <input
                    className="settings-text-input"
                    id={id}
                    value={form.folder}
                    onChange={(event) => update({ folder: event.target.value })}
                  />
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => {
                      window.piApp
                        ?.chooseMissionFolder()
                        .then((folder) => {
                          if (folder) update({ folder });
                        })
                        .catch((reason: unknown) => setError(missionErrorMessage(reason)));
                    }}
                  >
                    {t("missions.field.choose")}
                  </button>
                </div>
              )}
            </MissionField>
          ) : null}
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t("missions.editor.action")}
        description={t("missions.editor.actionHelp")}
      >
        <div className="assistant-editor__fields">
          <MissionField label={t("missions.field.action")}>
            {(id) => (
              <select
                className="settings-text-input"
                id={id}
                value={form.action}
                onChange={(event) => update({ action: event.target.value as MissionActionChoice })}
              >
                {(Object.keys(ACTION_KEYS) as MissionActionChoice[]).map((choice) => (
                  <option key={choice} value={choice}>
                    {t(ACTION_KEYS[choice])}
                  </option>
                ))}
              </select>
            )}
          </MissionField>
          {form.action !== "prompt" ? (
            <MissionField
              label={t(
                form.action === "script" ? "missions.field.script" : "missions.field.command",
              )}
              help={t(
                form.action === "script"
                  ? "missions.field.scriptHelp"
                  : "missions.field.commandHelp",
              )}
            >
              {(id) => (
                <textarea
                  className="settings-text-input assistant-field__text mission-editor__code"
                  id={id}
                  rows={5}
                  spellCheck={false}
                  value={form.actionText}
                  onChange={(event) => update({ actionText: event.target.value })}
                />
              )}
            </MissionField>
          ) : null}
        </div>
      </SettingsGroup>

      {form.action === "prompt" ? (
        <SettingsGroup
          title={t("missions.editor.steps")}
          description={t("missions.editor.stepsHelp")}
        >
          <div className="assistant-editor__fields">
            {form.steps.map((step, index) => (
              <div className="mission-editor__step" key={index} data-testid="mission-step">
                <MissionField label={t("missions.field.assistant", { step: index + 1 })}>
                  {(id) => (
                    <select
                      className="settings-text-input"
                      id={id}
                      value={step.assistantId}
                      onChange={(event) => setStep(index, { assistantId: event.target.value })}
                    >
                      {index === 0 ? <option value="">{t("missions.field.jarvis")}</option> : null}
                      {index > 0 && !step.assistantId ? (
                        <option value="">{t("missions.field.pick")}</option>
                      ) : null}
                      {assistants.map((assistant) => (
                        <option key={assistant.id} value={assistant.id}>
                          {`${assistant.icon ? `${assistant.icon} ` : ""}${localizedText(assistant.name, locale)}`}
                        </option>
                      ))}
                    </select>
                  )}
                </MissionField>
                <MissionField label={t("missions.field.instruction")}>
                  {(id) => (
                    <textarea
                      className="settings-text-input assistant-field__text"
                      id={id}
                      rows={3}
                      value={step.instruction}
                      onChange={(event) => setStep(index, { instruction: event.target.value })}
                    />
                  )}
                </MissionField>
                {form.steps.length > 1 ? (
                  <button
                    className="button button--ghost"
                    type="button"
                    onClick={() => update({ steps: form.steps.filter((_, i) => i !== index) })}
                  >
                    {t("missions.editor.removeStep")}
                  </button>
                ) : null}
              </div>
            ))}
            {form.steps.length < MAX_MISSION_STEPS ? (
              <button
                className="button button--ghost"
                type="button"
                onClick={() =>
                  update({ steps: [...form.steps, { assistantId: "", instruction: "" }] })
                }
              >
                {t("missions.editor.addStep")}
              </button>
            ) : null}
            <MissionField label={t("missions.field.deliverable")}>
              {(id) => (
                <input
                  className="settings-text-input"
                  id={id}
                  value={form.deliverable}
                  onChange={(event) => update({ deliverable: event.target.value })}
                />
              )}
            </MissionField>
            <MissionField label={t("missions.field.rules")} help={t("missions.field.rulesHelp")}>
              {(id) => (
                <textarea
                  className="settings-text-input assistant-field__text"
                  id={id}
                  rows={3}
                  value={form.rules}
                  onChange={(event) => update({ rules: event.target.value })}
                />
              )}
            </MissionField>
          </div>
        </SettingsGroup>
      ) : null}

      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="settings-row assistant-workshop__actions">
        <button
          className="button button--primary"
          data-testid="mission-save"
          type="button"
          disabled={busy}
          onClick={save}
        >
          {t("missions.editor.save")}
        </button>
        <button className="button button--secondary" type="button" onClick={onClose}>
          {t("missions.editor.cancel")}
        </button>
      </div>
    </div>
  );
}
