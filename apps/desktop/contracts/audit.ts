/** Journal d'audit (issue #31, décision D12). */
export interface AuditConfig {
  readonly enabled: boolean;
  /** "none" : forme seule (défaut) ; "redacted" : arguments masqués et tronqués. */
  readonly content: "none" | "redacted";
  /** 1 à 365 jours ; 14 par défaut. */
  readonly retentionDays: number;
  readonly onWriteFailure: "best-effort" | "fail-closed";
}

export type AuditEventType =
  | "anchor"
  | "audit-started"
  | "audit-stopped"
  | "audit-purged"
  | "audit-chain-broken"
  | "tool-call"
  | "secret-access"
  | "approval"
  | "sandbox-denied"
  | "command-run"
  | "setting-changed"
  | "assistant-changed"
  | "assistant-saved"
  | "watch-started"
  | "watch-woke"
  | "watch-ended"
  | "mission-approved"
  | "mission-run"
  | "unreadable";

export type AuditDecision = "allowed" | "denied";
export type AuditDecider = "user" | "rule" | "reviewer" | "automatic";

export interface AuditEventInput {
  readonly type: AuditEventType;
  /** Étape d'un appel : "started", "finished", "asked", "decided". */
  readonly step?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  readonly callId?: string;
  readonly tool?: string;
  /** Cible réduite : chemin, programme lancé sans ses arguments, hôte. */
  readonly target?: string;
  readonly decision?: AuditDecision;
  readonly decidedBy?: AuditDecider;
  readonly reason?: string;
  readonly success?: boolean;
  readonly durationMs?: number;
  readonly model?: string;
  readonly user?: string;
  readonly detail?: string;
  /** Arguments, seulement en mode "redacted", masqués. */
  readonly args?: unknown;
}

export interface AuditEvent extends AuditEventInput {
  readonly id: string;
  readonly at: string;
}

export interface AuditIntegrity {
  readonly ok: boolean;
  /** Fichier et ligne de la première rupture. */
  readonly brokenAt?: string;
  readonly checkedAt: string;
}

export interface AuditQuery {
  readonly from?: string;
  readonly to?: string;
  readonly sessionId?: string;
  readonly tool?: string;
  readonly type?: AuditEventType;
  readonly decision?: AuditDecision;
  readonly decidedBy?: AuditDecider;
  readonly limit?: number;
}

/** Ce que l'écran « Activité » reçoit. */
export interface AuditState {
  readonly enabled: boolean;
  readonly config?: AuditConfig;
  readonly integrity?: AuditIntegrity;
  /** Le journal n'a pas pu écrire (et refuse les actions en fail-closed). */
  readonly writeFailed?: boolean;
}
