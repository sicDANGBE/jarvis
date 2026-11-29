/** Validation des actions de l'agent (issue #53). */
export const APPROVAL_MODES = ["read-only", "ask", "custom", "auto", "full"] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export function isApprovalMode(value: unknown): value is ApprovalMode {
  return typeof value === "string" && (APPROVAL_MODES as readonly string[]).includes(value);
}

/** Ce que l'agence administre (bloc `approvals` de la configuration). */
export interface ApprovalsConfig {
  /** Mode d'une nouvelle discussion ; « ask » par défaut. */
  readonly defaultMode: ApprovalMode;
  /** Vrai : l'utilisateur ne peut pas changer de mode. */
  readonly locked: boolean;
  /** Modes proposés à l'utilisateur. */
  readonly offeredModes: readonly ApprovalMode[];
  /** En mode personnalisé : outils autorisés sans demander. */
  readonly allowedTools: readonly string[];
  /** En mode personnalisé : préfixes de commande autorisés sans demander (« git status »). */
  readonly commandPrefixes: readonly string[];
  /** Le relecteur du mode « Approbation automatique » (issue #54). */
  readonly reviewer: ReviewerConfig;
}

export interface ReviewerConfig {
  /** Faux : le mode automatique demande à l'utilisateur. */
  readonly enabled: boolean;
  /** Observation : le relecteur juge, son verdict est seulement journalisé. */
  readonly observe: boolean;
  /** Délai d'un jugement ; au-delà, « incertain ». 30 s par défaut. */
  readonly timeoutMs: number;
  /** Modèle relecteur (fournisseur:modèle) ; par défaut celui de la discussion. */
  readonly model?: string;
}

/** Le mode d'une discussion et ce que l'utilisateur peut en faire. */
export interface ApprovalModeState {
  readonly mode: ApprovalMode;
  readonly locked: boolean;
  readonly offeredModes: readonly ApprovalMode[];
}
