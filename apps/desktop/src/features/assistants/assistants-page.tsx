import { useCallback, useEffect, useState } from "react";

import type { AssistantDefinition, AssistantWorkshopState } from "../../../contracts/assistants";
import type { ManagedSettingView } from "../../../contracts/managed-settings";
import { localizedText } from "../../../contracts/packages";
import { useTranslation, type MessageKey } from "../../i18n";
import { NotebookView, useNotebook } from "../notebooks/notebook";
import { SettingsAssistants } from "../settings/settings-assistants";
import { SettingsGroup, SettingsRow } from "../settings/settings-utils";
import { AssistantEditor } from "./assistant-editor";
import { assistantToForm, emptyAssistantForm, type AssistantForm } from "./assistant-form";

const ORIGIN_KEYS: Record<AssistantDefinition["origin"], MessageKey> = {
  builtin: "assistants.origin.builtin",
  package: "assistants.origin.package",
  agency: "assistants.origin.agency",
  user: "assistants.origin.user",
};

function errorMessage(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(reason);
}

type Editing =
  | { readonly kind: "new"; readonly form: AssistantForm }
  | { readonly kind: "draft"; readonly form: AssistantForm }
  | { readonly kind: "existing"; readonly form: AssistantForm; readonly id: string };

/**
 * Settings › Assistants (A3, issue #94): the workshop. Create an assistant through a guided
 * interview or from a blank sheet, review the interview's drafts, edit, try, version, share.
 */
export function AssistantsPage({
  onStartInterview,
}: {
  /** Opens a new thread with `/atelier` ready to send (or `/atelier <id>` to improve one). */
  readonly onStartInterview?: (assistantId?: string) => void;
}) {
  const { t, locale } = useTranslation();
  const [state, setState] = useState<AssistantWorkshopState | undefined>();
  const [settings, setSettings] = useState<readonly ManagedSettingView[]>([]);
  const [editing, setEditing] = useState<Editing | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [notebookOf, setNotebookOf] = useState<AssistantDefinition | undefined>();
  const notebook = useNotebook();

  const reload = useCallback(() => {
    window.piApp
      ?.getAssistantWorkshop()
      .then(setState)
      .catch((reason: unknown) => setError(errorMessage(reason)));
  }, []);
  useEffect(() => {
    reload();
    window.piApp
      ?.getManagedSettings()
      .then(setSettings)
      .catch(() => setSettings([]));
  }, [reload]);

  const act = (action: () => Promise<unknown> | undefined, done?: string) => {
    setError(undefined);
    setNotice(undefined);
    void Promise.resolve(action())
      .then(() => {
        if (done) setNotice(done);
        reload();
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
  };

  const name = (assistant: AssistantDefinition) => localizedText(assistant.name, locale);
  const messages = (
    <>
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
    </>
  );

  if (editing) {
    const saved =
      editing.kind === "existing"
        ? state?.assistants.find((assistant) => assistant.id === editing.id)
        : editing.kind === "draft"
          ? state?.assistants.find((assistant) => assistant.id === editing.form.id)
          : undefined;
    return (
      <>
        {messages}
        <AssistantEditor
          // A restore or a save refreshes `saved`; the form keeps what the user typed.
          key={`${editing.kind}:${editing.form.id}`}
          initial={editing.form}
          isNew={editing.kind !== "existing" && !saved}
          {...(saved ? { saved } : {})}
          onClose={() => {
            setEditing(undefined);
            reload();
          }}
          onSaved={(assistant) => {
            setNotice(t("assistants.saved", { name: name(assistant), version: assistant.version }));
            setEditing({ kind: "existing", id: assistant.id, form: assistantToForm(assistant) });
            reload();
          }}
        />
      </>
    );
  }

  if (notebookOf) {
    return (
      <NotebookView
        assistantId={notebookOf.id}
        name={name(notebookOf)}
        onClose={() => {
          setNotebookOf(undefined);
          // A promoted lesson made a new version of the assistant.
          reload();
        }}
      />
    );
  }

  const shipped = state?.shipped ?? {};
  return (
    <>
      <SettingsGroup
        title={t("assistants.workshop.title")}
        description={t("assistants.workshop.description")}
      >
        <div className="settings-row assistant-workshop__actions">
          {onStartInterview ? (
            <button
              className="button button--primary"
              data-testid="assistant-interview"
              type="button"
              onClick={() => onStartInterview()}
            >
              {t("assistants.workshop.interview")}
            </button>
          ) : null}
          <button
            className="button button--secondary"
            data-testid="assistant-new"
            type="button"
            onClick={() => setEditing({ kind: "new", form: emptyAssistantForm })}
          >
            {t("assistants.workshop.blank")}
          </button>
          <button
            className="button button--secondary"
            type="button"
            onClick={() =>
              act(async () => {
                const imported = (await window.piApp?.importAssistants()) ?? [];
                if (imported.length > 0) {
                  setNotice(t("assistants.imported", { names: imported.map(name).join(", ") }));
                }
              })
            }
          >
            {t("assistants.workshop.import")}
          </button>
        </div>
        {messages}
      </SettingsGroup>

      {state && state.drafts.length > 0 ? (
        <SettingsGroup
          title={t("assistants.drafts.title")}
          description={t("assistants.drafts.description")}
        >
          {state.drafts.map((draft) => (
            <SettingsRow
              key={draft.id}
              title={`${draft.icon ? `${draft.icon} ` : ""}${name(draft)}`}
              description={localizedText(draft.business.reason, locale)}
            >
              <div className="settings-row__actions" data-testid={`assistant-draft-${draft.id}`}>
                <button
                  className="button button--primary"
                  type="button"
                  onClick={() => setEditing({ kind: "draft", form: assistantToForm(draft) })}
                >
                  {t("assistants.drafts.review")}
                </button>
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() => act(() => window.piApp?.discardAssistantDraft(draft.id))}
                >
                  {t("assistants.drafts.discard")}
                </button>
              </div>
            </SettingsRow>
          ))}
        </SettingsGroup>
      ) : null}

      <SettingsGroup title={t("assistants.list.title")}>
        {(state?.assistants ?? []).map((assistant) => {
          const replaces = assistant.origin === "user" ? shipped[assistant.id] : undefined;
          return (
            <SettingsRow
              key={assistant.id}
              title={`${assistant.icon ? `${assistant.icon} ` : ""}${name(assistant)}`}
              description={`${localizedText(assistant.business.reason, locale)} ${t(ORIGIN_KEYS[assistant.origin])} · ${t("assistants.version", { version: assistant.version })}`}
            >
              <div className="settings-row__actions" data-testid={`assistant-row-${assistant.id}`}>
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() =>
                    setEditing({
                      kind: "existing",
                      id: assistant.id,
                      form: assistantToForm(assistant),
                    })
                  }
                >
                  {t("assistants.list.edit")}
                </button>
                <button
                  className="button button--secondary"
                  data-testid={`assistant-notebook-${assistant.id}`}
                  type="button"
                  onClick={() => setNotebookOf(assistant)}
                >
                  {t("notebook.open", {
                    count: (notebook?.lessons ?? []).filter(
                      (lesson) => lesson.assistantId === assistant.id && lesson.state !== "retired",
                    ).length,
                  })}
                </button>
                {onStartInterview ? (
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => onStartInterview(assistant.id)}
                  >
                    {t("assistants.list.improve")}
                  </button>
                ) : null}
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() =>
                    act(async () => {
                      const written = await window.piApp?.exportAssistant(assistant.id);
                      if (written) setNotice(t("assistants.exported", { path: written }));
                    })
                  }
                >
                  {t("assistants.list.export")}
                </button>
                {assistant.origin === "user" ? (
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={() => {
                      const message =
                        replaces !== undefined
                          ? t("assistants.list.resetConfirm", { name: name(assistant) })
                          : t("assistants.list.removeConfirm", { name: name(assistant) });
                      if (!window.confirm(message)) return;
                      act(() => window.piApp?.removeAssistant(assistant.id));
                    }}
                  >
                    {replaces !== undefined
                      ? t("assistants.list.reset")
                      : t("assistants.list.remove")}
                  </button>
                ) : null}
              </div>
            </SettingsRow>
          );
        })}
      </SettingsGroup>

      {state && state.errors.length > 0 ? (
        <SettingsGroup title={t("assistants.errors.title")}>
          {state.errors.map((entry) => (
            <SettingsRow key={entry.file} title={entry.file} description={entry.error} />
          ))}
        </SettingsGroup>
      ) : null}

      <SettingsAssistants
        settings={settings}
        onChange={(key, value) => {
          setError(undefined);
          window.piApp
            ?.setManagedSetting(key, value)
            .then(setSettings)
            .catch((reason: unknown) => setError(errorMessage(reason)));
        }}
      />
    </>
  );
}
