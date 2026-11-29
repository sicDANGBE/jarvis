import { Component, Fragment, type ReactNode } from "react";
import { translate, useTranslation, type MessageKey, type Translate } from "../i18n";
import type { DesktopAppView, StateHydrationFailure } from "./desktop-app-state";

export type DesktopStartupSurfaceState =
  | { readonly kind: "loading" }
  | {
      readonly kind: "failed";
      readonly failure: StateHydrationFailure;
      readonly retrying: boolean;
    }
  | { readonly kind: "crashed" };

export interface DesktopStartupCopy {
  readonly title: string;
  readonly body: string;
  readonly status: "loading" | "failed" | "crashed";
}

/** Message keys for each startup copy; translated when the copy is read. */
interface StartupCopyKeys {
  readonly title: MessageKey;
  readonly body: MessageKey;
  readonly status: DesktopStartupCopy["status"];
}

const LOADING_COPY: StartupCopyKeys = {
  title: "app.startup.loading.title",
  body: "app.startup.loading.body",
  status: "loading",
};

const STATE_FAILED_COPY: StartupCopyKeys = {
  title: "app.startup.failed.title",
  body: "app.startup.stateFailed.body",
  status: "failed",
};

const BRIDGE_FAILED_COPY: StartupCopyKeys = {
  title: "app.startup.failed.title",
  body: "app.startup.bridgeFailed.body",
  status: "failed",
};

const CRASHED_COPY: StartupCopyKeys = {
  title: "app.startup.crashed.title",
  body: "app.startup.crashed.body",
  status: "crashed",
};

function translateCopy(copy: StartupCopyKeys, t: Translate): DesktopStartupCopy {
  return { title: t(copy.title), body: t(copy.body), status: copy.status };
}

/** The product name on the startup card; a brand, not copy. */
const BRAND_NAME = "jarvis";

export function startupSurfaceCopy(
  state: DesktopStartupSurfaceState,
  t: Translate = translate,
): DesktopStartupCopy {
  if (state.kind === "loading") {
    return translateCopy(LOADING_COPY, t);
  }
  if (state.kind === "crashed") {
    return translateCopy(CRASHED_COPY, t);
  }
  if (state.failure.code === "bridge-unavailable") {
    return translateCopy(BRIDGE_FAILED_COPY, t);
  }
  return translateCopy(STATE_FAILED_COPY, t);
}

export function rendererBoundaryCopy(t: Translate = translate): DesktopStartupCopy {
  return translateCopy(CRASHED_COPY, t);
}

interface DesktopStartupSurfaceProps {
  readonly state: DesktopStartupSurfaceState;
  readonly onRetry: () => void;
  readonly onRelaunch?: () => void;
}

export function DesktopStartupSurface({ state, onRetry, onRelaunch }: DesktopStartupSurfaceProps) {
  const { t } = useTranslation();
  const copy = startupSurfaceCopy(state, t);
  const retrying = state.kind === "failed" ? state.retrying : false;
  const showActions = copy.status !== "loading";
  const showRelaunch =
    Boolean(onRelaunch) &&
    (state.kind === "crashed" ||
      (state.kind === "failed" && state.failure.code !== "bridge-unavailable"));

  return (
    <div className="shell shell--loading">
      <main
        className="loading-card"
        data-testid="shell-status-card"
        data-status={copy.status}
        data-retrying={retrying ? "true" : "false"}
        data-failure={state.kind === "failed" ? state.failure.code : undefined}
      >
        <div className="loading-card__eyebrow">{BRAND_NAME}</div>
        <h1>{copy.title}</h1>
        <p>{copy.body}</p>
        {showActions ? (
          <div className="loading-card__actions">
            <button
              className="button button--primary"
              data-testid="hydrate-retry"
              type="button"
              disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? t("app.startup.retrying") : t("app.startup.retry")}
            </button>
            {showRelaunch ? (
              <button
                className="button button--ghost"
                data-testid="hydrate-relaunch"
                type="button"
                onClick={onRelaunch}
              >
                {t("app.startup.relaunch")}
              </button>
            ) : null}
          </div>
        ) : null}
      </main>
    </div>
  );
}

interface RendererErrorBoundaryProps {
  readonly children: ReactNode;
  readonly onRelaunch?: () => void;
}

interface RendererErrorBoundaryState {
  readonly hasError: boolean;
  readonly remountKey: number;
}

export class RendererErrorBoundary extends Component<
  RendererErrorBoundaryProps,
  RendererErrorBoundaryState
> {
  state: RendererErrorBoundaryState = { hasError: false, remountKey: 0 };

  static getDerivedStateFromError(): Pick<RendererErrorBoundaryState, "hasError"> {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.error("[renderer] render tree failed", error);
  }

  private readonly handleRetry = (): void => {
    this.setState((current) => ({
      hasError: false,
      remountKey: current.remountKey + 1,
    }));
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <DesktopStartupSurface
          state={{ kind: "crashed" }}
          onRetry={this.handleRetry}
          onRelaunch={this.props.onRelaunch}
        />
      );
    }
    return <Fragment key={this.state.remountKey}>{this.props.children}</Fragment>;
  }
}

export function toStartupSurfaceState(view: DesktopAppView): DesktopStartupSurfaceState {
  if (view.kind === "failed") {
    return view;
  }
  return { kind: "loading" };
}
