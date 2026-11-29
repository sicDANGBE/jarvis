import type { DesktopUser } from "./user";

/** Sign-in state as the renderer sees it (issue #16). Tokens never leave the main process. */
export interface AuthState {
  /** The configuration declares identity providers: the app stays locked until sign-in. */
  readonly required: boolean;
  readonly providers: readonly { readonly id: string; readonly label: string }[];
  readonly status: "signed-out" | "signing-in" | "signed-in";
  readonly providerId?: string;
  readonly user?: DesktopUser;
  readonly error?: string;
}
