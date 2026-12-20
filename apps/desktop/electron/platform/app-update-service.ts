/**
 * Déroulé de la mise à jour depuis l'application (issue #35) : vérification au démarrage puis
 * toutes les 4 heures, proposition, téléchargement vérifié, installation au redémarrage.
 *
 * Une version `forced` se télécharge seule et s'installe au prochain moment calme (aucune réponse
 * en cours), après un avertissement. Tout échec laisse la version installée en place.
 */
import type { AppUpdateState } from "../../contracts/account";
import {
  applyStagedUpdate,
  downloadUpdate,
  findUpdate,
  stageUpdate,
  updateWorkDir,
  type InstallTarget,
  type StagedUpdate,
  type UpdateChannel,
  type UpdateNetwork,
  type UpdateOffer,
  type UpdatePlatform,
  type UpdateSource,
} from "./app-update";

export interface AppUpdateServiceDeps {
  readonly currentVersion: string;
  readonly channel: UpdateChannel;
  readonly platform: UpdatePlatform | undefined;
  readonly publicKeys: readonly string[];
  readonly network: UpdateNetwork;
  readonly target: () => Promise<InstallTarget>;
  /** Sources du moment : la politique réseau et la configuration peuvent changer. */
  readonly sources: () => UpdateSource[];
  /** Raison d'attendre (une réponse en cours…), ou undefined si Jarvis peut redémarrer. */
  readonly busyReason: () => Promise<string | undefined>;
  /** Enregistre brouillons et discussions avant de quitter. */
  readonly beforeRestart: () => Promise<void>;
  readonly restart: (program: string) => void;
  /** Installation impossible sur ce poste : ouvre la page de la version. */
  readonly openPage: (offer: UpdateOffer) => Promise<void>;
  /** Nouvelle version proposée (notification), une fois par version. */
  readonly notifyAvailable: (offer: UpdateOffer) => void;
  /** Avertit qu'une version imposée va s'installer ; se résout quand on peut redémarrer. */
  readonly warnForced: (offer: UpdateOffer) => Promise<void>;
  readonly now?: () => Date;
  readonly log?: (message: string) => void;
}

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const INITIAL_DELAY_MS = 15_000;
const QUIET_POLL_MS = 30_000;

export class AppUpdateService {
  private state: AppUpdateState;
  private offer: UpdateOffer | undefined;
  private staged: StagedUpdate | undefined;
  private notified: string | undefined;
  private running: Promise<unknown> | undefined;
  private forcedLoop = false;
  private stopped = false;
  private readonly listeners = new Set<(state: AppUpdateState) => void>();

  constructor(private readonly deps: AppUpdateServiceDeps) {
    this.state = {
      status: "idle",
      currentVersion: deps.currentVersion,
      channel: deps.channel,
      canInstall: false,
    };
    deps
      .target()
      .then((target) => this.patch({ canInstall: target.kind !== "manual" }))
      .catch((error: unknown) => deps.log?.(`install target: ${String(error)}`));
  }

  getState(): AppUpdateState {
    return this.state;
  }

  onChange(listener: (state: AppUpdateState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(state: AppUpdateState): void {
    this.state = state;
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (error) {
        this.deps.log?.(`listener failed: ${String(error)}`);
      }
    }
  }

  /** Applique un changement ; une valeur undefined retire le champ. */
  private patch(change: { [K in keyof AppUpdateState]?: AppUpdateState[K] | undefined }): void {
    const next: Record<string, unknown> = { ...this.state, ...change };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    this.set(next as unknown as AppUpdateState);
  }

  private base(): AppUpdateState {
    return {
      currentVersion: this.deps.currentVersion,
      channel: this.deps.channel,
      canInstall: this.state.canInstall,
      status: "idle",
    };
  }

  private offerState(offer: UpdateOffer): Partial<AppUpdateState> {
    return {
      version: offer.version,
      notes: offer.notes,
      forced: offer.forced,
      source: offer.source.kind,
    };
  }

  /** Cherche une nouvelle version. Une vérification déjà en cours n'est pas doublée. */
  async check(): Promise<AppUpdateState> {
    if (this.busy()) return this.state;
    if (!this.deps.platform) {
      this.set({ ...this.base(), status: "no-source", error: "plateforme non publiée" });
      return this.state;
    }
    this.set({
      ...this.base(),
      status: "checking",
      ...(this.offer ? this.offerState(this.offer) : {}),
    });
    const result = await findUpdate({
      currentVersion: this.deps.currentVersion,
      channel: this.deps.channel,
      platform: this.deps.platform,
      sources: this.deps.sources(),
      publicKeys: this.deps.publicKeys,
      network: this.deps.network,
    });
    const checkedAt = (this.deps.now?.() ?? new Date()).toISOString();
    switch (result.status) {
      case "no-source":
        this.set({ ...this.base(), status: "no-source", checkedAt });
        break;
      case "error":
        this.set({ ...this.base(), status: "error", error: result.message, checkedAt });
        break;
      case "up-to-date":
        this.offer = undefined;
        this.set({ ...this.base(), status: "up-to-date", source: result.source.kind, checkedAt });
        break;
      case "available": {
        const sameVersion = this.staged?.version === result.offer.version;
        this.offer = result.offer;
        this.set({
          ...this.base(),
          status: sameVersion ? "ready" : "available",
          ...this.offerState(result.offer),
          checkedAt,
        });
        if (result.offer.forced && this.state.canInstall) this.installForced();
        else if (this.notified !== result.offer.version) {
          this.notified = result.offer.version;
          this.deps.notifyAvailable(result.offer);
        }
        break;
      }
    }
    return this.state;
  }

  private busy(): boolean {
    return (
      this.state.status === "checking" ||
      this.state.status === "downloading" ||
      this.state.status === "installing"
    );
  }

  /** Télécharge et vérifie la version proposée, prête à remplacer la version installée. */
  private async prepare(offer: UpdateOffer): Promise<StagedUpdate | undefined> {
    if (this.staged?.version === offer.version) return this.staged;
    const target = await this.deps.target();
    if (target.kind === "manual") return undefined;
    this.patch({ status: "downloading", progress: 0, error: undefined });
    try {
      const downloaded = await downloadUpdate(
        offer,
        updateWorkDir(target, offer.version),
        this.deps.network,
        (progress) => {
          if (progress - (this.state.progress ?? 0) >= 0.01 || progress === 1) {
            this.patch({ progress });
          }
        },
      );
      this.staged = await stageUpdate(target, offer.version, downloaded);
      this.patch({ status: "ready", progress: 1 });
      return this.staged;
    } catch (error) {
      this.patch({ status: "error", error: (error as Error).message, progress: undefined });
      throw error;
    }
  }

  /**
   * « Mettre à jour et redémarrer » : télécharge si besoin, vérifie que rien ne tourne, remplace la
   * version installée et relance Jarvis. Sans installation possible, ouvre la page de la version.
   */
  async install(): Promise<AppUpdateState> {
    const offer = this.offer;
    if (!offer || this.busy() || this.running) return this.state;
    const run = (async () => {
      const staged = await this.prepare(offer);
      if (!staged) {
        await this.deps.openPage(offer);
        return;
      }
      const busy = await this.deps.busyReason();
      if (busy) {
        this.patch({ status: "ready", error: busy });
        return;
      }
      await this.apply(staged);
    })();
    this.running = run;
    try {
      await run;
    } catch {
      // L'erreur est dans l'état.
    } finally {
      this.running = undefined;
    }
    return this.state;
  }

  private async apply(staged: StagedUpdate): Promise<void> {
    this.patch({ status: "installing", error: undefined });
    try {
      await this.deps.beforeRestart();
      const program = await applyStagedUpdate(staged);
      this.staged = undefined;
      this.deps.restart(program);
    } catch (error) {
      this.staged = undefined;
      this.patch({
        status: "error",
        error: `installation impossible, la version ${this.deps.currentVersion} reste en place : ${(error as Error).message}`,
      });
      throw error;
    }
  }

  /** Version imposée : téléchargement en arrière-plan, puis installation au prochain moment calme. */
  private installForced(): void {
    if (this.forcedLoop) return;
    this.forcedLoop = true;
    this.runForced().catch((error: unknown) => {
      this.deps.log?.(`forced update failed: ${String(error)}`);
    });
  }

  private async runForced(): Promise<void> {
    try {
      const offer = this.offer;
      if (!offer) return;
      const staged = await this.prepare(offer);
      if (!staged) return;
      while (!this.stopped && (await this.deps.busyReason())) {
        await new Promise((resolve) => setTimeout(resolve, QUIET_POLL_MS));
      }
      while (!this.stopped) {
        await this.deps.warnForced(offer);
        if ((await this.deps.busyReason()) === undefined) break;
        // Une réponse a repris pendant l'avertissement : on attend le prochain moment calme.
        while (!this.stopped && (await this.deps.busyReason())) {
          await new Promise((resolve) => setTimeout(resolve, QUIET_POLL_MS));
        }
      }
      if (this.stopped) return;
      await this.apply(staged);
    } catch (error) {
      this.deps.log?.(`forced update failed: ${(error as Error).message}`);
    } finally {
      this.forcedLoop = false;
    }
  }

  /** Vérification automatique : 15 s après le démarrage, puis toutes les 4 heures. */
  start(): () => void {
    const run = () => {
      void this.check().catch((error: unknown) =>
        this.deps.log?.(`check failed: ${String(error)}`),
      );
    };
    const timeout = setTimeout(run, INITIAL_DELAY_MS);
    const interval = setInterval(run, CHECK_INTERVAL_MS);
    return () => {
      this.stopped = true;
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }
}
