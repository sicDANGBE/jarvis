/**
 * Synthèse vocale (issue #47) : un morceau de texte rendu en son par un service compatible
 * OpenAI (`POST /v1/audio/speech` : Speaches, Kokoro-FastAPI, openedai-speech avec Piper,
 * LocalAI…). L'appel part du process main, donc par la passerelle réseau.
 */
import { SPEECH_MAX_CHARS, type SpeechAudio } from "../../contracts/speech";
import { baseUrl, networkErrorMessage } from "./dictation";

export interface SpeechConfig {
  readonly url: string;
  readonly model: string;
  /** Voix du service (`ff_siwis`, `fr_FR-siwis-medium`…) ; vide : celle du service. */
  readonly voice: string;
  /** Vitesse de lecture, 1 par défaut. */
  readonly speed: number;
  readonly apiKey?: string;
}

/** Au-delà, la réponse n'est pas un morceau de parole raisonnable. */
const MAX_AUDIO_BYTES = 32 * 1024 * 1024;

export function speechUrl(url: string): string {
  return `${baseUrl(url)}/audio/speech`;
}

export async function synthesizeSpeech(
  config: SpeechConfig,
  text: string,
  options: { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<SpeechAudio> {
  const input = text.trim().slice(0, SPEECH_MAX_CHARS);
  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(speechUrl(config.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        input,
        ...(config.voice ? { voice: config.voice } : {}),
        ...(config.speed !== 1 ? { speed: config.speed } : {}),
        response_format: "wav",
      }),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    throw new Error(networkErrorMessage(error));
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`HTTP ${response.status}${detail ? ` : ${detail}` : ""}`);
  }
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_AUDIO_BYTES) throw new Error("réponse trop volumineuse");
  const audio = new Uint8Array(await response.arrayBuffer());
  if (audio.byteLength > MAX_AUDIO_BYTES) throw new Error("réponse trop volumineuse");
  if (audio.byteLength === 0) throw new Error("réponse vide");
  const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  return { audio, mimeType: type.startsWith("audio/") ? type : "audio/wav" };
}

export interface SpeechServiceDeps {
  readonly available: () => boolean;
  /** La configuration complète (clé du coffre comprise), ou une erreur lisible. */
  readonly config: () => Promise<SpeechConfig>;
  readonly failed: (detail: string) => string;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Une demande en cours par fenêtre : la suivante, ou l'arrêt de la lecture, annule la
 * précédente, pour que rien ne continue de parler (ni de sortir) après un arrêt.
 */
export class SpeechService {
  private readonly pending = new Map<number, AbortController>();

  constructor(private readonly deps: SpeechServiceDeps) {}

  available(): boolean {
    return this.deps.available();
  }

  async synthesize(owner: number, text: unknown): Promise<SpeechAudio> {
    if (typeof text !== "string" || !text.trim() || text.length > SPEECH_MAX_CHARS) {
      throw new Error(this.deps.failed("texte invalide"));
    }
    if (!this.deps.available()) throw new Error(this.deps.failed("non réglée"));
    this.cancel(owner);
    const controller = new AbortController();
    this.pending.set(owner, controller);
    try {
      const config = await this.deps.config();
      return await synthesizeSpeech(config, text, {
        signal: controller.signal,
        ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
      });
    } catch (error) {
      throw new Error(
        this.deps.failed(controller.signal.aborted ? "interrompue" : networkErrorMessage(error)),
      );
    } finally {
      if (this.pending.get(owner) === controller) this.pending.delete(owner);
    }
  }

  cancel(owner: number): void {
    this.pending.get(owner)?.abort();
    this.pending.delete(owner);
  }
}
