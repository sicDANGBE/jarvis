import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";

import {
  EMPTY_BROWSER_STATE,
  type BrowserActivity,
  type BrowserState,
} from "../../../contracts/browser";
import type { PiDesktopApi } from "../../../contracts/ipc";
import { useTranslation, type MessageKey } from "../../i18n";

const ACTIVITY_KEYS: Record<BrowserActivity["action"], MessageKey> = {
  open: "browser.activity.open",
  read: "browser.activity.read",
  click: "browser.activity.click",
  fill: "browser.activity.fill",
};
const ACTIVITY_VISIBLE_MS = 8_000;

/**
 * The built-in browser (issue #28). The page itself is a native view the main process draws over
 * the viewport below; this panel reports where, and shows the address and the agent's last action.
 */
export function BrowserPanel({ api }: { readonly api: PiDesktopApi | undefined }) {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<BrowserState>(EMPTY_BROWSER_STATE);
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [activity, setActivity] = useState<BrowserActivity | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    api
      .getBrowserState()
      .then((initial) => {
        if (alive) setState(initial);
      })
      .catch(() => undefined);
    const offState = api.onBrowserState(setState);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offActivity = api.onBrowserActivity((next) => {
      setActivity(next);
      clearTimeout(timer);
      timer = setTimeout(() => setActivity(null), ACTIVITY_VISIBLE_MS);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      offState();
      offActivity();
    };
  }, [api]);

  useEffect(() => {
    if (!editing) setAddress(state.url);
  }, [editing, state.url]);

  // Keep the native page over the viewport; hide it when the panel goes away.
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!api || !element) return undefined;
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        api
          .setBrowserBounds({
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
          })
          .catch(() => undefined);
      });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    window.addEventListener("resize", report);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", report);
      api.setBrowserBounds(null).catch(() => undefined);
    };
  }, [api]);

  const navigate = (action: "back" | "forward" | "reload" | "stop") => {
    api?.browserNavigate(action).catch(() => undefined);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!api || !address.trim()) return;
    setError("");
    setEditing(false);
    api.browserOpen(address).catch((cause: unknown) => {
      setError(
        cause instanceof Error
          ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
          : String(cause),
      );
    });
  };

  return (
    <section className="browser-panel" data-testid="browser-panel" aria-label={t("browser.title")}>
      <form className="browser-toolbar" onSubmit={submit}>
        <button
          type="button"
          className="browser-nav"
          aria-label={t("browser.back")}
          disabled={!state.canGoBack}
          onClick={() => navigate("back")}
        >
          ‹
        </button>
        <button
          type="button"
          className="browser-nav"
          aria-label={t("browser.forward")}
          disabled={!state.canGoForward}
          onClick={() => navigate("forward")}
        >
          ›
        </button>
        <button
          type="button"
          className="browser-nav"
          aria-label={state.loading ? t("browser.stop") : t("browser.reload")}
          disabled={!state.url}
          onClick={() => navigate(state.loading ? "stop" : "reload")}
        >
          {state.loading ? "×" : "↻"}
        </button>
        <input
          className="browser-address"
          aria-label={t("browser.address")}
          placeholder={t("browser.addressPlaceholder")}
          value={address}
          spellCheck={false}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          onChange={(event) => setAddress(event.target.value)}
        />
      </form>
      {activity ? (
        <p className="browser-activity" data-testid="browser-activity" role="status">
          {t(ACTIVITY_KEYS[activity.action], { target: activity.target })}
        </p>
      ) : null}
      {error ? (
        <p className="browser-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="browser-viewport" ref={viewport} data-testid="browser-viewport">
        {state.url ? null : <p className="browser-empty">{t("browser.empty")}</p>}
      </div>
    </section>
  );
}
