/**
 * Mode de validation de chaque discussion (issue #53), choisi comme le modèle et gardé dans
 * `<userData>/approval-modes.json`. L'agence fixe le mode par défaut, les modes proposés et peut
 * verrouiller le choix ; l'utilisateur ne peut que choisir parmi ce qu'elle propose.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

import {
  isApprovalMode,
  type ApprovalMode,
  type ApprovalModeState,
  type ApprovalsConfig,
} from "../../contracts/approvals";

export class ApprovalModes {
  private modes: Record<string, ApprovalMode> | undefined;

  constructor(
    private readonly filePath: string,
    private readonly config: () => ApprovalsConfig,
  ) {}

  get(sessionId: string): ApprovalMode {
    const config = this.config();
    if (config.locked) return config.defaultMode;
    const chosen = this.load()[sessionId];
    return chosen && config.offeredModes.includes(chosen) ? chosen : config.defaultMode;
  }

  state(sessionId: string): ApprovalModeState {
    const config = this.config();
    return { mode: this.get(sessionId), locked: config.locked, offeredModes: config.offeredModes };
  }

  set(sessionId: string, mode: unknown): ApprovalModeState {
    const config = this.config();
    if (config.locked) throw new Error("Le mode de validation est fixé par l'agence.");
    if (!isApprovalMode(mode) || !config.offeredModes.includes(mode)) {
      throw new Error("Mode de validation non proposé.");
    }
    const modes = { ...this.load(), [sessionId]: mode };
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(modes, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.filePath);
    this.modes = modes;
    return this.state(sessionId);
  }

  private load(): Record<string, ApprovalMode> {
    if (this.modes) return this.modes;
    let modes: Record<string, ApprovalMode> = {};
    if (existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as Record<string, unknown>;
        modes = Object.fromEntries(
          Object.entries(parsed).filter((entry): entry is [string, ApprovalMode] =>
            isApprovalMode(entry[1]),
          ),
        );
      } catch {
        modes = {};
      }
    }
    this.modes = modes;
    return modes;
  }
}
