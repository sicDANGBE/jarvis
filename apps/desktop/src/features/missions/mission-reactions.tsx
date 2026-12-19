import { useEffect, useId, useState } from "react";

import type { MissionReactionKind, MissionRun, MissionsState } from "../../../contracts/missions";
import { useTranslation, type MessageKey } from "../../i18n";
import { RunLessons } from "../notebooks/notebook";

export const REACTION_KEYS: Record<MissionReactionKind, MessageKey> = {
  validate: "missions.reaction.validate",
  correct: "missions.reaction.correct",
  redo: "missions.reaction.redo",
  never: "missions.reaction.never",
};

const NOTE_KEYS: Record<Exclude<MissionReactionKind, "validate">, MessageKey> = {
  correct: "missions.reaction.correctNote",
  redo: "missions.reaction.redoNote",
  never: "missions.reaction.neverNote",
};

/** A run waits for a reaction until one is given; a corrected run waits for the next one. */
export function awaitsReaction(run: MissionRun): boolean {
  return run.status !== "running" && (!run.reaction || run.reaction.kind === "correct");
}

export function missionErrorMessage(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(reason);
}

/**
 * The four reactions to a run's report (A4, issue #95). "Valider" records at once; the three
 * others ask for a note: what is wrong, what to do differently, what never to do again.
 */
export function MissionReactions({
  run,
  onReacted,
}: {
  readonly run: MissionRun;
  readonly onReacted: () => void;
}) {
  const { t } = useTranslation();
  const noteId = useId();
  const [kind, setKind] = useState<Exclude<MissionReactionKind, "validate"> | undefined>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const send = (reaction: MissionReactionKind, text?: string) => {
    setBusy(true);
    setError(undefined);
    window.piApp
      ?.reactToMissionRun({ runId: run.id, kind: reaction, ...(text ? { note: text } : {}) })
      .then(() => {
        setKind(undefined);
        setNote("");
        onReacted();
      })
      .finally(() => setBusy(false))
      .catch((reason: unknown) => setError(missionErrorMessage(reason)));
  };

  if (run.status === "running") return null;
  return (
    <div className="mission-reactions" data-testid={`mission-reactions-${run.id}`}>
      <div
        className="mission-reactions__buttons"
        role="group"
        aria-label={t("missions.reaction.label")}
      >
        <button
          className="button button--primary"
          type="button"
          disabled={busy}
          onClick={() => send("validate")}
        >
          {t(REACTION_KEYS.validate)}
        </button>
        {(["correct", "redo", "never"] as const).map((entry) => (
          <button
            key={entry}
            className="button button--secondary"
            type="button"
            aria-pressed={kind === entry}
            disabled={busy || (entry === "correct" && !run.sessionId)}
            onClick={() => setKind(kind === entry ? undefined : entry)}
          >
            {t(REACTION_KEYS[entry])}
          </button>
        ))}
      </div>
      {kind ? (
        <div className="mission-reactions__note">
          <label htmlFor={noteId}>{t(NOTE_KEYS[kind])}</label>
          <textarea
            className="settings-text-input assistant-field__text"
            id={noteId}
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <button
            className="button button--primary"
            type="button"
            disabled={busy || !note.trim()}
            onClick={() => send(kind, note.trim())}
          >
            {t("missions.reaction.send")}
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="app-config-message app-config-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Reads the missions, and again each time the main process reports a change. */
export function useMissions(): {
  readonly state: MissionsState | undefined;
  readonly reload: () => void;
  readonly error: string | undefined;
} {
  const [state, setState] = useState<MissionsState | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    window.piApp
      ?.getMissions()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(missionErrorMessage(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);
  useEffect(() => window.piApp?.onMissionsChanged(() => setTick((value) => value + 1)), []);
  return { state, reload: () => setTick((value) => value + 1), error };
}

/**
 * Shown above the composer in a mission run's thread: the mission's name and, once the run is
 * over, the reactions to its report.
 */
export function MissionRunBar({ sessionId }: { readonly sessionId: string }) {
  const { t } = useTranslation();
  const { state, reload } = useMissions();
  const run = state?.runs.find((entry) => entry.sessionId === sessionId);
  const mission = run && state?.missions.find((entry) => entry.id === run.missionId);
  if (!run || !mission) return null;
  return (
    <div className="mission-run-bar" data-testid="mission-run-bar">
      <span className="mission-run-bar__title">
        {run.status === "running"
          ? t("missions.bar.running", { title: mission.title })
          : run.reaction && !awaitsReaction(run)
            ? t("missions.bar.reacted", {
                title: mission.title,
                reaction: t(REACTION_KEYS[run.reaction.kind]),
              })
            : t("missions.bar.ready", { title: mission.title })}
      </span>
      {awaitsReaction(run) ? <MissionReactions run={run} onReacted={reload} /> : null}
      <RunLessons runId={run.id} />
    </div>
  );
}
