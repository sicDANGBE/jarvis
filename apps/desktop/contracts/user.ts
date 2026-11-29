/** The signed-in user as the renderer sees it (simulated in development, see local-config.ts). */
export interface DesktopUser {
  readonly displayName: string;
  readonly isAdmin: boolean;
  /** Plan or usage quota to recall next to the name, when the configuration provides one. */
  readonly plan?: string;
  /** Where the identity comes from: simulated in development, or an OIDC provider (issue #16). */
  readonly source?: "simulated" | "oidc";
  readonly username?: string;
  readonly email?: string;
  /** Roles read from the identity token. */
  readonly roles?: readonly string[];
  /** The identity provider's label, for "Connected with …". */
  readonly providerLabel?: string;
}
