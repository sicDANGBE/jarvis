import { useEffect, useState, type ReactNode } from "react";

import type { AuthState } from "../../../contracts/auth";
import { useTranslation } from "../../i18n";
import { JarvisLogoMark } from "../../ui/icons";

/** Follows the main process's sign-in state (issue #16). */
export function useAuthState(): AuthState | undefined {
  const [state, setState] = useState<AuthState | undefined>();
  useEffect(() => {
    let active = true;
    window.piApp
      ?.getAuthState?.()
      .then((next) => {
        if (active) setState(next);
      })
      .catch((error: unknown) => console.error("[renderer] getAuthState failed", error));
    const stop = window.piApp?.onAuthStateChanged?.((next) => setState(next));
    return () => {
      active = false;
      stop?.();
    };
  }, []);
  return state;
}

/**
 * Keeps Jarvis locked until the user signs in, when the configuration declares identity providers.
 * Without providers (local mode: the user of this computer administers Jarvis), the app opens directly.
 */
export function AuthGate({ children }: { readonly children: ReactNode }) {
  const state = useAuthState();
  if (!window.piApp?.getAuthState) return <>{children}</>;
  if (!state) return null;
  if (!state.required || state.status === "signed-in") return <>{children}</>;
  return <SignInScreen state={state} />;
}

function SignInScreen({ state }: { readonly state: AuthState }) {
  const { t } = useTranslation();
  const signingIn = state.status === "signing-in";
  const signIn = (providerId: string) => {
    window.piApp?.signIn(providerId).catch((error: unknown) => {
      console.error("[renderer] signIn failed", error);
    });
  };
  return (
    <main className="sign-in" data-testid="sign-in-screen">
      <div className="sign-in__card">
        <span className="sign-in__logo" aria-hidden="true">
          <JarvisLogoMark />
        </span>
        <h1 className="sign-in__title">{t("auth.title")}</h1>
        <p className="sign-in__subtitle">{t("auth.subtitle")}</p>
        {signingIn ? (
          <div className="sign-in__pending" role="status">
            <p>{t("auth.pending")}</p>
            <button
              className="button button--secondary"
              type="button"
              onClick={() => {
                window.piApp?.cancelSignIn().catch(console.error);
              }}
            >
              {t("auth.cancel")}
            </button>
          </div>
        ) : (
          <div className="sign-in__providers">
            {state.providers.map((provider) => (
              <button
                className="button button--primary sign-in__provider"
                key={provider.id}
                type="button"
                onClick={() => signIn(provider.id)}
              >
                {t("auth.signInWith", { provider: provider.label })}
              </button>
            ))}
          </div>
        )}
        {state.error ? (
          <p className="sign-in__error" role="alert">
            {state.error}
          </p>
        ) : null}
        <p className="sign-in__note">{t("auth.note")}</p>
      </div>
    </main>
  );
}
