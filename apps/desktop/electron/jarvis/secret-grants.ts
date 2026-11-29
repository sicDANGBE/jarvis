/**
 * Autorisations d'usage des secrets (issue #14, décision D5).
 *
 * Un secret ne sert à un outil qu'avec l'accord de l'utilisateur : ponctuel (non enregistré), pour
 * une discussion ou pour un projet. Les autorisations durables sont enregistrées dans
 * `<userData>/secret-grants.json` (noms et portées seulement, jamais de valeur), consultables et
 * révocables depuis Réglages › Coffre-fort.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";

import type { SecretGrantScope, SecretGrantView } from "../../contracts/vault";

export interface GrantContext {
  readonly sessionId: string;
  readonly projectPath: string;
}

function isGrant(value: unknown): value is SecretGrantView {
  if (typeof value !== "object" || value === null) return false;
  const grant = value as Record<string, unknown>;
  return (
    typeof grant.secret === "string" &&
    (grant.scope === "session" || grant.scope === "project") &&
    typeof grant.target === "string" &&
    typeof grant.grantedAt === "string"
  );
}

export class SecretGrants {
  private grants: SecretGrantView[];

  constructor(
    private readonly filePath: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.grants = this.read();
  }

  list(): readonly SecretGrantView[] {
    return [...this.grants].sort(
      (a, b) => a.secret.localeCompare(b.secret) || a.scope.localeCompare(b.scope),
    );
  }

  isGranted(secret: string, context: GrantContext): boolean {
    return this.grants.some(
      (grant) =>
        grant.secret === secret &&
        ((grant.scope === "session" && grant.target === context.sessionId) ||
          (grant.scope === "project" && grant.target === context.projectPath)),
    );
  }

  grant(secret: string, scope: SecretGrantScope, context: GrantContext): void {
    const target = scope === "session" ? context.sessionId : context.projectPath;
    if (this.grants.some((g) => g.secret === secret && g.scope === scope && g.target === target)) {
      return;
    }
    this.grants.push({ secret, scope, target, grantedAt: this.now().toISOString() });
    this.write();
  }

  revoke(secret: string, scope: SecretGrantScope, target: string): void {
    this.replace(
      this.grants.filter((g) => !(g.secret === secret && g.scope === scope && g.target === target)),
    );
  }

  /** Quand un secret est supprimé, ses autorisations disparaissent avec lui. */
  revokeSecret(secret: string): void {
    this.replace(this.grants.filter((grant) => grant.secret !== secret));
  }

  private replace(next: SecretGrantView[]): void {
    if (next.length === this.grants.length) return;
    this.grants = next;
    this.write();
  }

  private read(): SecretGrantView[] {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.filePath, "utf8"));
      const grants = (raw as { grants?: unknown }).grants;
      return Array.isArray(grants) ? grants.filter(isGrant) : [];
    } catch {
      return [];
    }
  }

  private write(): void {
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify({ version: 1, grants: this.grants }, null, 2), {
      mode: 0o600,
    });
    renameSync(temporary, this.filePath);
  }
}
