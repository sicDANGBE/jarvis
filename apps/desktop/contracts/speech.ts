/** Synthèse vocale (issue #47) : ce que le renderer et le process main échangent. */

/** Un morceau de texte lu d'un coup ; le renderer découpe les réponses plus longues. */
export const SPEECH_MAX_CHARS = 1000;

/** Vitesses de lecture proposées (`speed` de l'API). */
export const SPEECH_SPEEDS = ["0.8", "1", "1.2", "1.5"] as const;

export interface SpeechAvailability {
  /** Un service et un modèle sont réglés, et la lecture à voix haute est active. */
  readonly available: boolean;
}

export interface SpeechAudio {
  /** Le son du morceau, tel que le service l'a rendu. */
  readonly audio: Uint8Array;
  readonly mimeType: string;
}
