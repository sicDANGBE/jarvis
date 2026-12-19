import { useEffect, useId, useState } from "react";

import {
  acceptedTokens,
  type Lesson,
  type LessonAction,
  type NotebookState,
} from "../../../contracts/notebooks";
import { useTranslation, type MessageKey } from "../../i18n";
import { useAuthState } from "../auth/auth-gate";
import { SettingsGroup } from "../settings/settings-utils";

/** Reads the notebook, and again each time the main process reports a change. */
export function useNotebook(): NotebookState | undefined {
  const [state, setState] = useState<NotebookState | undefined>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    window.piApp
      ?.getNotebook()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tick]);
  useEffect(() => window.piApp?.onNotebookChanged(() => setTick((value) => value + 1)), []);
  return state;
}

// Kept here rather than imported, so the missions' reaction bar can show the lessons.
const REACTION_KEYS: Record<"correct" | "redo" | "never", MessageKey> = {
  correct: "missions.reaction.correct",
  redo: "missions.reaction.redo",
  never: "missions.reaction.never",
};

function errorMessage(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(reason);
}

const ACTION_KEYS: Record<LessonAction, MessageKey> = {
  accept: "notebook.lesson.accept",
  refuse: "notebook.lesson.refuse",
  retire: "notebook.lesson.retire",
  restore: "notebook.lesson.restore",
  remove: "notebook.lesson.remove",
  promote: "notebook.lesson.promote",
};

/** One lesson: its text, where it comes from, and what can be done with it in its state. */
function LessonItem({ lesson, showAssistant }: { lesson: Lesson; showAssistant?: boolean }) {
  const { t, locale } = useTranslation();
  const isAdmin = useAuthState()?.user?.isAdmin === true;
  const fieldId = useId();
  const [draft, setDraft] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const run = (action: LessonAction | "edit", text?: string) => {
    if (action === "remove" && !window.confirm(t("notebook.lesson.removeConfirm"))) return;
    if (action === "promote" && !window.confirm(t("notebook.lesson.promoteConfirm"))) return;
    setBusy(true);
    setError(undefined);
    window.piApp
      ?.updateLesson({ id: lesson.id, action, ...(text === undefined ? {} : { text }) })
      .then(() => setDraft(undefined))
      .finally(() => setBusy(false))
      .catch((reason: unknown) => setError(errorMessage(reason)));
  };

  const date = new Date(lesson.createdAt).toLocaleDateString(locale);
  const source =
    lesson.source.kind === "reaction"
      ? t("notebook.source.reaction", {
          date,
          mission: lesson.source.missionTitle,
          reaction: t(REACTION_KEYS[lesson.source.reaction]),
        })
      : lesson.source.kind === "merge"
        ? t("notebook.source.merge", { date, count: lesson.source.replaces.length })
        : t("notebook.source.manual", { date });
  const actions: readonly LessonAction[] =
    lesson.state === "proposed"
      ? ["accept", "refuse"]
      : lesson.state === "accepted"
        ? isAdmin
          ? ["retire", "promote"]
          : ["retire"]
        : ["restore", "remove"];
  const button = (action: LessonAction) => (
    <button
      key={action}
      className={`button ${action === "accept" ? "button--primary" : "button--secondary"}`}
      type="button"
      disabled={busy}
      onClick={() => run(action, action === "accept" ? draft : undefined)}
    >
      {t(ACTION_KEYS[action])}
    </button>
  );

  return (
    <li
      className={`notebook-lesson notebook-lesson--${lesson.state}`}
      data-testid="notebook-lesson"
    >
      {draft === undefined ? (
        <p className="notebook-lesson__text">
          {showAssistant ? <strong>@{lesson.assistantId} </strong> : null}
          {lesson.text}
        </p>
      ) : (
        <div className="notebook-lesson__edit">
          <label className="sr-only" htmlFor={fieldId}>
            {t("notebook.lesson.label")}
          </label>
          <textarea
            className="settings-text-input assistant-field__text"
            id={fieldId}
            rows={2}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
      )}
      <p className="notebook-lesson__source">
        {source}
        {lesson.promotedVersion !== undefined
          ? ` · ${t("notebook.lesson.promoted", { version: lesson.promotedVersion })}`
          : ""}
      </p>
      <div className="notebook-lesson__actions">
        {draft !== undefined && lesson.state !== "proposed" ? (
          <>
            <button
              className="button button--primary"
              type="button"
              disabled={busy || !draft.trim()}
              onClick={() => run("edit", draft)}
            >
              {t("notebook.lesson.save")}
            </button>
            <button
              className="button button--secondary"
              type="button"
              onClick={() => setDraft(undefined)}
            >
              {t("notebook.lesson.cancel")}
            </button>
          </>
        ) : (
          <>
            {actions.map(button)}
            {lesson.state !== "retired" && draft === undefined ? (
              <button
                className="button button--secondary"
                type="button"
                disabled={busy}
                onClick={() => setDraft(lesson.text)}
              >
                {t("notebook.lesson.edit")}
              </button>
            ) : null}
          </>
        )}
      </div>
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Under a reacted run (dashboard and thread bar): the reflection's state and the lessons it
 * proposed, to accept, edit or refuse there and then.
 */
export function RunLessons({ runId }: { readonly runId: string }) {
  const { t } = useTranslation();
  const state = useNotebook();
  const reflection = state?.reflections.find((entry) => entry.runId === runId);
  if (!state || !reflection) return null;
  const lessons = state.lessons.filter(
    (lesson) => lesson.source.kind === "reaction" && lesson.source.runId === runId,
  );
  return (
    <div className="run-lessons" data-testid={`run-lessons-${runId}`}>
      <p className="run-lessons__title">{t("notebook.run.title")}</p>
      {reflection.status === "running" ? (
        <p role="status">{t("notebook.run.running")}</p>
      ) : reflection.status === "failed" ? (
        <p role="status">{t("notebook.run.failed", { error: reflection.error ?? "" })}</p>
      ) : reflection.status === "skipped" ? (
        <p>{t("notebook.run.skipped")}</p>
      ) : lessons.length === 0 ? (
        <p>{t("notebook.run.none")}</p>
      ) : (
        <ul className="notebook-lessons">
          {lessons.map((lesson) => (
            <LessonItem key={lesson.id} lesson={lesson} showAssistant />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Settings › Assistants › Notebook (A5, issue #96): one assistant's lessons, by state. */
export function NotebookView({
  assistantId,
  name,
  onClose,
}: {
  readonly assistantId: string;
  readonly name: string;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const state = useNotebook();
  const addId = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const lessons = (state?.lessons ?? []).filter((lesson) => lesson.assistantId === assistantId);
  const tokens = acceptedTokens(lessons, assistantId);
  const budget = state?.budget ?? 2000;
  const accepted = lessons.filter((lesson) => lesson.state === "accepted");
  const merging = state?.merging.includes(assistantId) === true;

  const act = (action: () => Promise<unknown> | undefined, done?: string) => {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    Promise.resolve(action())
      .then(() => {
        if (done) setNotice(done);
      })
      .finally(() => setBusy(false))
      .catch((reason: unknown) => setError(errorMessage(reason)));
  };

  const section = (state: Lesson["state"], title: MessageKey) => {
    const list = lessons
      .filter((lesson) => lesson.state === state)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (list.length === 0) return null;
    return (
      <SettingsGroup title={`${t(title)} (${list.length})`}>
        <ul className="notebook-lessons" data-testid={`notebook-${state}`}>
          {list.map((lesson) => (
            <LessonItem key={lesson.id} lesson={lesson} />
          ))}
        </ul>
      </SettingsGroup>
    );
  };

  return (
    <div className="notebook" data-testid="notebook">
      <SettingsGroup title={t("notebook.title", { name })} description={t("notebook.description")}>
        <div className="notebook__summary">
          <meter
            aria-label={t("notebook.usage", { tokens, budget })}
            max={budget}
            min={0}
            value={Math.min(tokens, budget)}
          />
          <span data-testid="notebook-usage">{t("notebook.usage", { tokens, budget })}</span>
        </div>
        {tokens > budget ? (
          <p className="app-config-message app-config-message--error" role="alert">
            {t("notebook.full")}
          </p>
        ) : null}
        <div className="notebook__actions">
          <button
            className={`button ${tokens > budget ? "button--primary" : "button--secondary"}`}
            data-testid="notebook-merge"
            type="button"
            disabled={busy || merging || accepted.length < 2}
            onClick={() =>
              act(() => window.piApp?.mergeNotebook(assistantId), t("notebook.merged"))
            }
          >
            {merging ? t("notebook.merging") : t("notebook.merge")}
          </button>
          <button className="button button--secondary" type="button" onClick={onClose}>
            {t("notebook.back")}
          </button>
        </div>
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
      </SettingsGroup>

      {lessons.length === 0 ? <p className="notebook__empty">{t("notebook.empty")}</p> : null}
      {section("proposed", "notebook.section.proposed")}
      {section("accepted", "notebook.section.accepted")}
      {section("retired", "notebook.section.retired")}

      <SettingsGroup title={t("notebook.add.title")} description={t("notebook.add.hint")}>
        <div className="notebook__add">
          <label className="sr-only" htmlFor={addId}>
            {t("notebook.add.title")}
          </label>
          <textarea
            className="settings-text-input assistant-field__text"
            id={addId}
            rows={2}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            className="button button--primary"
            data-testid="notebook-add"
            type="button"
            disabled={busy || !text.trim()}
            onClick={() =>
              act(async () => {
                await window.piApp?.addLesson(assistantId, text.trim());
                setText("");
              })
            }
          >
            {t("notebook.add.button")}
          </button>
        </div>
      </SettingsGroup>
    </div>
  );
}
