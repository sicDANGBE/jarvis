/** A secret as the renderer sees it: never its value (see electron/jarvis/vault-service.ts). */
export interface VaultSecretSummary {
  readonly name: string;
  readonly updatedAt: string;
}

export type VaultState =
  | {
      readonly available: true;
      readonly secrets: readonly VaultSecretSummary[];
      readonly grants: readonly SecretGrantView[];
    }
  | { readonly available: false; readonly reason: string };

/** Where a permission to use a secret applies (issue #14). */
export type SecretGrantScope = "session" | "project";

/** A stored permission: the secret, and the discussion or project it is granted for. */
export interface SecretGrantView {
  readonly secret: string;
  readonly scope: SecretGrantScope;
  /** Session id for a discussion, folder path for a project. */
  readonly target: string;
  readonly grantedAt: string;
}

/** The user's answer when the agent asks to use a secret. */
export type SecretGrantAnswer = "deny" | "once" | SecretGrantScope;
