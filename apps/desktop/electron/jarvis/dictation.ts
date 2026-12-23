/**
 * Dictée (issue #46, décision D18) : transcription du micro par un point d'accès configuré, dans
 * l'un des deux protocoles (contracts/dictation.ts). Tout part du process main : chaque connexion
 * passe par la passerelle réseau, qui la juge, la note et avertit l'utilisateur. L'audio n'est
 * jamais écrit sur le disque.
 */
import { DICTATION_SAMPLE_RATE, type DictationProtocol } from "../../contracts/dictation";

export interface DictationConfig {
  /** Adresse de base, par exemple `http://srv:8000/v1`. */
  readonly url: string;
  readonly protocol: DictationProtocol;
  readonly model: string;
  /** Code de langue ISO 639-1 (`fr`), ou vide : détection par le modèle. */
  readonly language: string;
  readonly apiKey?: string;
}

/** Ce que reçoit l'appelant : texte reconnu, puis fin ou erreur. */
export interface DictationSink {
  text(text: string): void;
  done(): void;
  error(message: string): void;
}

export interface DictationSession {
  /** PCM16 mono 16 kHz, petit-boutiste. */
  append(pcm: Uint8Array): void;
  /** Fin de la dictée : le reste est transcrit, puis `done`. */
  stop(): void;
  /** Abandon immédiat, sans `done`. */
  cancel(): void;
}

const BYTES_PER_SECOND = DICTATION_SAMPLE_RATE * 2;
const FRAME_BYTES = (DICTATION_SAMPLE_RATE / 50) * 2; // 20 ms

/** Base de l'adresse, sans `/` final ni chemin de point d'accès. */
export function baseUrl(url: string): string {
  return url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(audio\/transcriptions|audio\/speech|realtime)$/, "");
}

export function transcriptionsUrl(url: string): string {
  return `${baseUrl(url)}/audio/transcriptions`;
}

/** `http(s)://hôte/v1` → `ws(s)://hôte/v1/realtime`. */
export function realtimeUrl(url: string): string {
  return `${baseUrl(url)}/realtime`.replace(/^http/, "ws");
}

/** Une adresse de point d'accès acceptable : http ou https, sans identifiants. */
export function isDictationUrl(value: string): boolean {
  if (value === "") return true;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username;
  } catch {
    return false;
  }
}

/** En-tête WAV (PCM16 mono) devant des échantillons bruts. */
export function encodeWav(pcm: Uint8Array, sampleRate = DICTATION_SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Énergie moyenne (RMS) d'une trame PCM16, entre 0 et 1. */
export function frameLevel(frame: Uint8Array): number {
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  let sum = 0;
  const samples = Math.floor(frame.byteLength / 2);
  for (let index = 0; index < samples; index += 1) {
    const sample = view.getInt16(index * 2, true) / 32768;
    sum += sample * sample;
  }
  return samples === 0 ? 0 : Math.sqrt(sum / samples);
}

export interface SegmenterOptions {
  /** Une tranche se coupe sur un silence au-delà de cette durée… */
  readonly minSeconds?: number;
  /** …et dans tous les cas à cette durée. */
  readonly maxSeconds?: number;
  /** Silence qui permet la coupe. */
  readonly silenceMs?: number;
  /** En dessous de ce niveau, une trame est silencieuse. */
  readonly silenceLevel?: number;
}

/**
 * Découpe le flux en tranches de quelques secondes, coupées sur un silence (D18 : « tranche par
 * tranche ») : le texte arrive au fil de la dictée, et aucune tranche ne dépasse la limite du
 * service. Une tranche sans voix n'est pas envoyée.
 */
export class Segmenter {
  private readonly chunks: Buffer[] = [];
  private bytes = 0;
  private pending = Buffer.alloc(0);
  private silentFrames = 0;
  private voiced = false;
  private readonly minBytes: number;
  private readonly maxBytes: number;
  private readonly silenceFrames: number;
  private readonly silenceLevel: number;

  constructor(options: SegmenterOptions = {}) {
    this.minBytes = Math.round((options.minSeconds ?? 4) * BYTES_PER_SECOND);
    this.maxBytes = Math.round((options.maxSeconds ?? 25) * BYTES_PER_SECOND);
    this.silenceFrames = Math.ceil((options.silenceMs ?? 600) / 20);
    this.silenceLevel = options.silenceLevel ?? 0.01;
  }

  /** Ajoute du PCM ; rend les tranches prêtes à transcrire. */
  push(pcm: Uint8Array): Buffer[] {
    const ready: Buffer[] = [];
    this.pending = Buffer.concat([this.pending, pcm]);
    while (this.pending.length >= FRAME_BYTES) {
      const frame = this.pending.subarray(0, FRAME_BYTES);
      this.pending = this.pending.subarray(FRAME_BYTES);
      this.chunks.push(Buffer.from(frame));
      this.bytes += frame.length;
      if (frameLevel(frame) < this.silenceLevel) this.silentFrames += 1;
      else {
        this.silentFrames = 0;
        this.voiced = true;
      }
      const pause = this.bytes >= this.minBytes && this.silentFrames >= this.silenceFrames;
      if (pause || this.bytes >= this.maxBytes) {
        const segment = this.take();
        if (segment) ready.push(segment);
      }
    }
    return ready;
  }

  /** Le reste, à la fin de la dictée. */
  flush(): Buffer | undefined {
    if (this.pending.length > 0) {
      this.chunks.push(this.pending);
      this.bytes += this.pending.length;
      this.pending = Buffer.alloc(0);
    }
    return this.take();
  }

  private take(): Buffer | undefined {
    const segment = this.voiced ? Buffer.concat(this.chunks) : undefined;
    this.chunks.length = 0;
    this.bytes = 0;
    this.silentFrames = 0;
    this.voiced = false;
    return segment;
  }
}

/** Le message lisible d'un échec réseau : la passerelle se cache souvent dans `cause`. */
export function networkErrorMessage(error: unknown): string {
  const cause = (error as { cause?: unknown } | null)?.cause;
  const inner = cause instanceof Error ? cause : error;
  return inner instanceof Error ? inner.message : String(inner);
}

function authHeaders(config: DictationConfig): Record<string, string> {
  return config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {};
}

/** Une tranche, transcrite par `POST …/audio/transcriptions`. */
export async function transcribeSegment(
  config: DictationConfig,
  wav: Buffer,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "dictee.wav");
  form.append("model", config.model);
  if (config.language) form.append("language", config.language);
  form.append("response_format", "json");
  const response = await fetchImpl(transcriptionsUrl(config.url), {
    method: "POST",
    headers: authHeaders(config),
    body: form,
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`HTTP ${response.status}${detail ? ` : ${detail}` : ""}`);
  }
  const body = (await response.json()) as { text?: unknown };
  return typeof body.text === "string" ? body.text.trim() : "";
}

/** Protocole `transcriptions` : tranches envoyées une à une, dans l'ordre. */
export function startTranscriptionsSession(
  config: DictationConfig,
  sink: DictationSink,
  options: { readonly fetchImpl?: typeof fetch; readonly segmenter?: SegmenterOptions } = {},
): DictationSession {
  const segmenter = new Segmenter(options.segmenter);
  const controller = new AbortController();
  let queue = Promise.resolve();
  let failed = false;
  let cancelled = false;
  const send = (segment: Buffer) => {
    queue = queue.then(async () => {
      if (failed || cancelled) return;
      try {
        const text = await transcribeSegment(
          config,
          encodeWav(segment),
          options.fetchImpl,
          controller.signal,
        );
        if (text && !cancelled) sink.text(text);
      } catch (error) {
        if (cancelled) return;
        failed = true;
        sink.error(networkErrorMessage(error));
      }
    });
  };
  return {
    append(pcm) {
      if (failed || cancelled) return;
      for (const segment of segmenter.push(pcm)) send(segment);
    },
    stop() {
      const rest = segmenter.flush();
      if (rest) send(rest);
      queue
        .then(() => {
          if (!failed && !cancelled) sink.done();
        })
        .catch(() => undefined);
    },
    cancel() {
      cancelled = true;
      controller.abort();
    },
  };
}

/** Ce que le protocole `realtime` attend d'un WebSocket (celui de Node, ou un double en test). */
export interface RealtimeSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: (() => void) | null;
}

export type RealtimeSocketFactory = (
  url: string,
  headers: Record<string, string>,
) => RealtimeSocket;

const nodeSocket: RealtimeSocketFactory = (url, headers) =>
  new WebSocket(url, { headers } as unknown as string[]) as unknown as RealtimeSocket;

/** Taille des envois de PCM sur le WebSocket : 4 096 octets, comme le client de vLLM. */
const REALTIME_CHUNK = 4096;

/**
 * Protocole `realtime` (vLLM, Voxtral Realtime) : `session.update` avec le modèle, un `commit`
 * pour démarrer, l'audio en `input_audio_buffer.append` (PCM16 base64), puis `commit` final ;
 * le texte arrive en `transcription.delta`, et `transcription.done` clôt la session.
 */
export function startRealtimeSession(
  config: DictationConfig,
  sink: DictationSink,
  options: { readonly socket?: RealtimeSocketFactory; readonly timeoutMs?: number } = {},
): DictationSession {
  const socket = (options.socket ?? nodeSocket)(realtimeUrl(config.url), authHeaders(config));
  let ready = false;
  let ended = false;
  let stopping = false;
  let buffered = Buffer.alloc(0);
  const outbox: string[] = [];
  let finalTimer: ReturnType<typeof setTimeout> | undefined;

  const post = (message: Record<string, unknown>) => {
    const data = JSON.stringify(message);
    if (ready) socket.send(data);
    else outbox.push(data);
  };
  const finish = (error?: string) => {
    if (ended) return;
    ended = true;
    if (finalTimer) clearTimeout(finalTimer);
    try {
      socket.close();
    } catch {
      // déjà fermé
    }
    if (error) sink.error(error);
    else sink.done();
  };
  const sendAudio = (all: boolean) => {
    while (buffered.length >= REALTIME_CHUNK || (all && buffered.length > 0)) {
      const chunk = buffered.subarray(0, REALTIME_CHUNK);
      buffered = buffered.subarray(chunk.length);
      post({ type: "input_audio_buffer.append", audio: chunk.toString("base64") });
    }
  };

  socket.onmessage = (event) => {
    let message: { type?: unknown; delta?: unknown; error?: unknown; message?: unknown };
    try {
      message = JSON.parse(String(event.data)) as typeof message;
    } catch {
      return;
    }
    if (message.type === "session.created") {
      ready = true;
      for (const data of outbox.splice(0)) socket.send(data);
    } else if (message.type === "transcription.delta" && typeof message.delta === "string") {
      if (message.delta) sink.text(message.delta);
    } else if (message.type === "transcription.done") {
      // Une tranche finie ; la session ne se clôt qu'au commit final.
      if (stopping) finish();
    } else if (message.type === "error") {
      const detail = message.error ?? message.message;
      finish(typeof detail === "string" ? detail : JSON.stringify(detail));
    }
  };
  socket.onerror = (event) => {
    finish(networkErrorMessage((event as { error?: unknown } | null)?.error ?? event));
  };
  socket.onclose = () => {
    if (!ended) {
      if (stopping) finish();
      else finish("connexion fermée par le serveur");
    }
  };

  post({
    type: "session.update",
    model: config.model,
    ...(config.language ? { language: config.language } : {}),
  });
  post({ type: "input_audio_buffer.commit" });

  return {
    append(pcm) {
      if (ended || stopping) return;
      buffered = Buffer.concat([buffered, pcm]);
      sendAudio(false);
    },
    stop() {
      if (ended || stopping) return;
      stopping = true;
      sendAudio(true);
      post({ type: "input_audio_buffer.commit", final: true });
      // Un serveur muet ne bloque pas la dictée.
      finalTimer = setTimeout(() => finish(), options.timeoutMs ?? 15_000);
    },
    cancel() {
      ended = true;
      if (finalTimer) clearTimeout(finalTimer);
      try {
        socket.close();
      } catch {
        // déjà fermé
      }
    },
  };
}

export function startDictationSession(
  config: DictationConfig,
  sink: DictationSink,
): DictationSession {
  return config.protocol === "realtime"
    ? startRealtimeSession(config, sink)
    : startTranscriptionsSession(config, sink);
}
