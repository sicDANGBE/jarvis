import { useCallback, useEffect, useRef, useState } from "react";

import {
  DICTATION_SAMPLE_RATE,
  type DictationAvailability,
  type DictationProtocol,
} from "../../../contracts/dictation";
import { useTranslation } from "../../i18n";
import { MicIcon, StopSquareIcon } from "../../ui/icons";
import { useManagedSettings } from "../settings/use-managed-settings";
import { toPcm16 } from "./dictation-text";

type Phase = "idle" | "starting" | "recording" | "finishing";

interface Capture {
  readonly stream: MediaStream;
  readonly context: AudioContext;
  readonly processor: ScriptProcessorNode;
}

function errorText(reason: unknown): string {
  const message = reason instanceof Error ? reason.message : String(reason);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

/**
 * Bouton micro du champ de saisie (issue #46) : le micro est capté tant qu'il est enfoncé ; le
 * texte reconnu arrive dans le brouillon, sans être envoyé, pour que l'utilisateur le relise.
 */
export function DictationButton({
  onText,
}: {
  /** Un morceau reconnu ; `first` pour le premier de la dictée. */
  readonly onText: (text: string, first: boolean, protocol: DictationProtocol) => void;
}) {
  const { t } = useTranslation();
  const { settings } = useManagedSettings();
  const [availability, setAvailability] = useState<DictationAvailability | undefined>();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | undefined>();
  const session = useRef<string | undefined>(undefined);
  const capture = useRef<Capture | undefined>(undefined);
  const received = useRef(0);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    let active = true;
    window.piApp
      ?.getDictation?.()
      .then((next) => {
        if (active) setAvailability(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [settings]);

  const release = useCallback(() => {
    const current = capture.current;
    capture.current = undefined;
    if (!current) return;
    current.processor.onaudioprocess = null;
    current.processor.disconnect();
    for (const track of current.stream.getTracks()) track.stop();
    void current.context.close().catch(() => undefined);
  }, []);

  useEffect(() => {
    const unsubscribe = window.piApp?.onDictationEvent?.((event) => {
      if (event.id !== session.current) return;
      if (event.kind === "text") {
        onTextRef.current(
          event.text,
          received.current === 0,
          availability?.protocol ?? "transcriptions",
        );
        received.current += 1;
        return;
      }
      session.current = undefined;
      release();
      setPhase("idle");
      if (event.kind === "error") setError(event.message);
    });
    return () => unsubscribe?.();
  }, [availability?.protocol, release]);

  // Quitter la discussion arrête la dictée.
  useEffect(
    () => () => {
      if (session.current) window.piApp?.cancelDictation(session.current);
      session.current = undefined;
      release();
    },
    [release],
  );

  const start = async () => {
    setError(undefined);
    setPhase("starting");
    received.current = 0;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      const context = new AudioContext({ sampleRate: DICTATION_SAMPLE_RATE });
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const mute = context.createGain();
      mute.gain.value = 0;
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      capture.current = { stream, context, processor };
      const id = await window.piApp!.startDictation();
      session.current = id;
      processor.onaudioprocess = (event) => {
        if (session.current !== id) return;
        window.piApp?.sendDictationAudio(id, toPcm16(event.inputBuffer.getChannelData(0)));
      };
      setPhase("recording");
    } catch (reason) {
      release();
      session.current = undefined;
      setPhase("idle");
      setError(t("dictation.unavailable", { detail: errorText(reason) }));
    }
  };

  const stop = () => {
    const id = session.current;
    if (capture.current) capture.current.processor.onaudioprocess = null;
    release();
    if (!id) return;
    setPhase("finishing");
    window.piApp?.stopDictation(id);
  };

  if (!availability?.available) return null;
  const recording = phase === "recording" || phase === "starting";
  return (
    <>
      {error ? (
        <span className="composer__dictation-error" role="alert" data-testid="dictation-error">
          {error}
        </span>
      ) : null}
      <button
        aria-label={recording ? t("dictation.stop") : t("dictation.start")}
        aria-pressed={recording}
        className={`icon-button composer__dictation${recording ? " composer__dictation--on" : ""}`}
        data-testid="dictation"
        data-phase={phase}
        disabled={phase === "finishing" || phase === "starting"}
        title={phase === "finishing" ? t("dictation.finishing") : undefined}
        type="button"
        onClick={() => {
          if (phase === "recording") stop();
          else if (phase === "idle") start().catch(() => undefined);
        }}
      >
        {recording ? <StopSquareIcon /> : <MicIcon />}
      </button>
    </>
  );
}
