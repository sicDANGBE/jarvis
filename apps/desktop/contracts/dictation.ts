/**
 * Dictée (issue #46, décision D18) : le renderer capte le micro en PCM16 mono 16 kHz et l'envoie au
 * process main, qui le transcrit par un point d'accès configuré. Deux protocoles :
 * - `transcriptions` : `POST /v1/audio/transcriptions` (OpenAI, vLLM + Whisper…), par tranches ;
 * - `realtime` : WebSocket `/v1/realtime` de vLLM (Voxtral Realtime), en continu.
 */
export const DICTATION_PROTOCOLS = ["transcriptions", "realtime"] as const;
export type DictationProtocol = (typeof DICTATION_PROTOCOLS)[number];

/** Fréquence d'échantillonnage du PCM16 envoyé par le renderer. */
export const DICTATION_SAMPLE_RATE = 16_000;
/** Taille maximale d'un envoi de PCM du renderer vers le main (octets). */
export const DICTATION_MAX_CHUNK_BYTES = 64 * 1024;

export interface DictationAvailability {
  readonly available: boolean;
  readonly protocol: DictationProtocol;
}

/** Texte reconnu, au fil de l'eau ; `done` clôt la dictée. */
export type DictationEvent =
  | { readonly id: string; readonly kind: "text"; readonly text: string }
  | { readonly id: string; readonly kind: "done" }
  | { readonly id: string; readonly kind: "error"; readonly message: string };
