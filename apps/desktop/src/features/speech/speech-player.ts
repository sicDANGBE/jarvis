import { useSyncExternalStore } from "react";

import type { SpeechAudio } from "../../../contracts/speech";
import { MANAGED_SETTINGS_CHANGED } from "../settings/use-managed-settings";
import { speechChunks, speechText } from "./speech-text";

export interface SpeechState {
  readonly available: boolean;
  /** La réponse lue (ou en préparation), désignée par son appelant. */
  readonly key?: string;
  readonly phase: "idle" | "loading" | "playing";
  readonly error?: { readonly key: string; readonly message: string };
}

function errorText(reason: unknown): string {
  const message = reason instanceof Error ? reason.message : String(reason);
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

/**
 * Lecture à voix haute (issue #47) : une seule réponse lue à la fois dans la fenêtre. Les
 * morceaux sont demandés au process main l'un après l'autre, le suivant pendant que le
 * précédent se lit ; l'arrêt coupe le son et la demande en cours aussitôt.
 */
class SpeechPlayer {
  private state: SpeechState = { available: false, phase: "idle" };
  private readonly listeners = new Set<() => void>();
  private generation = 0;
  private started = false;
  private audio: HTMLAudioElement | undefined;
  private finishAudio: (() => void) | undefined;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (!this.started) {
      this.started = true;
      this.refresh();
      window.addEventListener(MANAGED_SETTINGS_CHANGED, () => this.refresh());
    }
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): SpeechState => this.state;

  private set(next: Partial<SpeechState>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  private refresh(): void {
    window.piApp
      ?.getSpeech?.()
      .then(({ available }) => {
        if (!available && this.state.phase !== "idle") this.stop();
        this.set({ available });
      })
      .catch(() => undefined);
  }

  async play(key: string, markdown: string): Promise<void> {
    this.stop();
    const generation = ++this.generation;
    const chunks = speechChunks(speechText(markdown));
    if (chunks.length === 0) return;
    this.set({ key, phase: "loading", error: undefined });
    const request = (text: string) =>
      window.piApp!.synthesizeSpeech(text).then(
        (audio) => ({ audio }),
        (reason: unknown) => ({ error: errorText(reason) }),
      );
    try {
      let next: ReturnType<typeof request> | undefined = request(chunks[0]!);
      for (let index = 0; next; index += 1) {
        const result: Awaited<ReturnType<typeof request>> = await next;
        if (generation !== this.generation) return;
        if ("error" in result) {
          this.set({ error: { key, message: result.error } });
          return;
        }
        const following = chunks[index + 1];
        next = following === undefined ? undefined : request(following);
        this.set({ phase: "playing" });
        await this.playAudio(result.audio);
        if (generation !== this.generation) return;
        if (next) this.set({ phase: "loading" });
      }
    } finally {
      if (generation === this.generation) this.set({ key: undefined, phase: "idle" });
    }
  }

  private playAudio({ audio, mimeType }: SpeechAudio): Promise<void> {
    const url = URL.createObjectURL(new Blob([new Uint8Array(audio)], { type: mimeType }));
    const element = new Audio(url);
    this.audio = element;
    return new Promise<void>((resolve) => {
      const finish = () => {
        element.onended = null;
        element.onerror = null;
        URL.revokeObjectURL(url);
        if (this.audio === element) this.audio = undefined;
        if (this.finishAudio === finish) this.finishAudio = undefined;
        resolve();
      };
      this.finishAudio = finish;
      element.onended = finish;
      element.onerror = finish;
      element.play().catch(finish);
    });
  }

  stop(): void {
    this.generation += 1;
    if (this.state.phase !== "idle") window.piApp?.cancelSpeech();
    this.audio?.pause();
    this.finishAudio?.();
    if (this.state.phase !== "idle" || this.state.key) this.set({ key: undefined, phase: "idle" });
  }
}

export const speechPlayer = new SpeechPlayer();

export function useSpeech(): SpeechState {
  return useSyncExternalStore(speechPlayer.subscribe, speechPlayer.snapshot);
}
