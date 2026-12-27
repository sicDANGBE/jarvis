/*
 * Tâches planifiées application fermée (décision D8, issue #37) : quand le réglage est activé,
 * Jarvis installe sous $HOME une minuterie `systemd --user` qui lance `--daemon --run-due`.
 * Sans `systemd --user`, les tâches tournent seulement quand l'application est ouverte.
 */
import { existsSync } from "node:fs";

import type { BackgroundTasksState } from "../../contracts/ipc";
import {
  installUserIntegration,
  type SystemctlRunner,
  uninstallUserIntegration,
  userIntegrationPaths,
} from "./user-daemon";

export interface BackgroundTasksOptions {
  /** Linux, et un lanceur stable (AppImage ou binaire installé). */
  readonly supported: boolean;
  readonly homeDir: string;
  readonly enabled: () => boolean;
  readonly launchPath: () => string;
  readonly everyMinutes?: number;
  readonly systemctl?: SystemctlRunner;
  readonly env?: NodeJS.ProcessEnv;
  /** Tests in root containers only: the uid the root refusal checks. */
  readonly uid?: number;
}

export class BackgroundTasks {
  private current: BackgroundTasksState;
  private pending: Promise<void> = Promise.resolve();

  constructor(private readonly options: BackgroundTasksOptions) {
    this.current = { supported: options.supported, enabled: false, daemon: false };
  }

  /** L'état après la dernière synchronisation demandée. */
  async state(): Promise<BackgroundTasksState> {
    await this.pending;
    return this.current;
  }

  /** Met les fichiers de $HOME en accord avec le réglage ; une seule synchronisation à la fois. */
  sync(): Promise<void> {
    this.pending = this.pending
      .then(() => this.apply())
      .catch((error: unknown) => {
        this.current = {
          supported: this.options.supported,
          enabled: this.options.enabled(),
          daemon: false,
          detail: error instanceof Error ? error.message : String(error),
        };
      });
    return this.pending;
  }

  private async apply(): Promise<void> {
    const enabled = this.options.enabled();
    const { supported, homeDir, systemctl, env } = this.options;
    if (!supported) {
      this.current = { supported, enabled, daemon: false };
      return;
    }
    if (!enabled) {
      // Only undo what Jarvis installed: no systemctl call when nothing is there.
      if (existsSync(userIntegrationPaths(homeDir, env).serviceFile)) {
        await uninstallUserIntegration({
          homeDir,
          ...(systemctl ? { systemctl } : {}),
          ...(env ? { env } : {}),
        });
      }
      this.current = { supported, enabled, daemon: false };
      return;
    }
    const result = await installUserIntegration({
      homeDir,
      launchPath: this.options.launchPath(),
      everyMinutes: this.options.everyMinutes ?? 5,
      enableDaemon: true,
      autostart: false,
      ...(this.options.uid !== undefined ? { uid: this.options.uid } : {}),
      ...(systemctl ? { systemctl } : {}),
      ...(env ? { env } : {}),
    });
    this.current = {
      supported,
      enabled,
      daemon: result.daemon,
      ...(result.detail ? { detail: result.detail.slice(0, 300) } : {}),
    };
  }
}
