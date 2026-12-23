import { useTranslation } from "../../i18n";
import { SpeakerIcon, StopSquareIcon } from "../../ui/icons";
import { speechPlayer, useSpeech } from "./speech-player";

/**
 * « Lire » sous une réponse (issue #47) : lit la réponse à voix haute, ou arrête la lecture en
 * cours. Absent tant qu'aucun service de synthèse vocale n'est réglé.
 */
export function ReadAloudButton({ id, text }: { readonly id: string; readonly text: string }) {
  const { t } = useTranslation();
  const speech = useSpeech();
  if (!speech.available) return null;
  const active = speech.key === id;
  const error = speech.error?.key === id ? speech.error.message : undefined;
  const label = active ? t("speech.stop") : t("speech.read");
  return (
    <>
      <button
        type="button"
        className={`timeline-item__action${active ? " timeline-item__action--on" : ""}`}
        aria-label={label}
        aria-pressed={active}
        title={label}
        data-testid="read-aloud"
        data-phase={active ? speech.phase : "idle"}
        onClick={() => {
          if (active) speechPlayer.stop();
          else speechPlayer.play(id, text).catch(() => undefined);
        }}
      >
        {active ? <StopSquareIcon /> : <SpeakerIcon />}
        <span className="timeline-item__action-label">
          {active
            ? speech.phase === "loading"
              ? t("speech.loading")
              : t("speech.stopShort")
            : t("speech.readShort")}
        </span>
      </button>
      {error ? (
        <span className="timeline-item__action-error" role="alert" data-testid="read-aloud-error">
          {error}
        </span>
      ) : null}
    </>
  );
}

/** Vrai quand cette réponse se lit : sa barre d'actions reste alors visible. */
export function useReadingAloud(id: string): boolean {
  const speech = useSpeech();
  return speech.key === id || speech.error?.key === id;
}
