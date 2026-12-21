/**
 * Dictées en cours (issue #46) : une par fenêtre au plus, liée au renderer qui l'a ouverte et
 * close avec lui. Le texte reconnu part vers ce seul renderer.
 */
import { randomUUID } from "node:crypto";

import {
  DICTATION_MAX_CHUNK_BYTES,
  type DictationAvailability,
  type DictationEvent,
} from "../../contracts/dictation";
import {
  startDictationSession,
  type DictationConfig,
  type DictationSession,
  type DictationSink,
} from "./dictation";

export interface DictationOwner {
  readonly id: number;
  send(event: DictationEvent): void;
  once(event: "destroyed", listener: () => void): void;
}

export interface DictationServiceDeps {
  readonly availability: () => DictationAvailability;
  /** La configuration complète (clé du coffre comprise), ou une erreur lisible. */
  readonly config: () => Promise<DictationConfig>;
  readonly start?: (config: DictationConfig, sink: DictationSink) => DictationSession;
  readonly failed: (detail: string) => string;
}

export class DictationService {
  private readonly sessions = new Map<
    string,
    { readonly owner: number; readonly session: DictationSession }
  >();

  constructor(private readonly deps: DictationServiceDeps) {}

  availability(): DictationAvailability {
    return this.deps.availability();
  }

  async start(owner: DictationOwner): Promise<string> {
    if (!this.deps.availability().available) throw new Error(this.deps.failed("not configured"));
    for (const [id, entry] of this.sessions) {
      if (entry.owner === owner.id) this.cancel(owner.id, id);
    }
    const config = await this.deps.config();
    const id = randomUUID();
    const end = () => this.sessions.delete(id);
    const sink: DictationSink = {
      text: (text) => owner.send({ id, kind: "text", text }),
      done: () => {
        end();
        owner.send({ id, kind: "done" });
      },
      error: (message) => {
        end();
        owner.send({ id, kind: "error", message: this.deps.failed(message) });
      },
    };
    const session = (this.deps.start ?? startDictationSession)(config, sink);
    this.sessions.set(id, { owner: owner.id, session });
    owner.once("destroyed", () => this.cancel(owner.id, id));
    return id;
  }

  append(owner: number, id: unknown, pcm: unknown): void {
    const entry = this.find(owner, id);
    if (!entry || !(pcm instanceof Uint8Array) || pcm.byteLength > DICTATION_MAX_CHUNK_BYTES) {
      return;
    }
    entry.session.append(pcm);
  }

  stop(owner: number, id: unknown): void {
    this.find(owner, id)?.session.stop();
  }

  cancel(owner: number, id: unknown): void {
    const entry = this.find(owner, id);
    if (!entry) return;
    this.sessions.delete(id as string);
    entry.session.cancel();
  }

  private find(owner: number, id: unknown) {
    if (typeof id !== "string") return undefined;
    const entry = this.sessions.get(id);
    return entry?.owner === owner ? entry : undefined;
  }
}
