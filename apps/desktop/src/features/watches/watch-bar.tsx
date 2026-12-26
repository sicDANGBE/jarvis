import { useEffect, useState } from "react";

import type { WatchSummary } from "../../../contracts/watches";
import { useTranslation } from "../../i18n";

/** Above the composer: what the agent follows on its own in this discussion, and how to stop it. */
export function WatchBar({ sessionId }: { readonly sessionId: string }) {
  const { t, locale } = useTranslation();
  const [watches, setWatches] = useState<readonly WatchSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      window.piApp
        ?.getWatches()
        .then((next) => {
          if (!cancelled) setWatches(next);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = window.piApp?.onWatchesChanged(load);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const shown = watches.filter((watch) => watch.sessionId === sessionId);
  if (shown.length === 0) return null;
  const time = (value: string) => {
    const date = new Date(value);
    const today = date.toDateString() === new Date().toDateString();
    return date.toLocaleString(locale, {
      ...(today ? {} : { weekday: "long" }),
      hour: "2-digit",
      minute: "2-digit",
    });
  };
  return (
    <ul className="watch-bar" data-testid="watch-bar">
      {shown.map((watch) => (
        <li key={watch.id} className="watch-bar__item">
          <span>
            {t("watches.bar.following", { title: watch.title, until: time(watch.expiresAt) })}
            {watch.lastWakeAt
              ? ` ${t("watches.bar.lastWake", { at: time(watch.lastWakeAt) })}`
              : ""}
            {watch.repair ? (
              <span className="watch-bar__repair">
                {t(watch.repair.outsideSandbox ? "watches.bar.repairHost" : "watches.bar.repair", {
                  count: watch.repair.usesLeft,
                })}{" "}
                <code>{watch.repair.command}</code>
              </span>
            ) : null}
          </span>
          <button
            className="button button--secondary"
            type="button"
            aria-label={t("watches.bar.stopLabel", { title: watch.title })}
            onClick={() => {
              window.piApp?.stopWatch(watch.id).catch(() => undefined);
            }}
          >
            {t("watches.bar.stop")}
          </button>
        </li>
      ))}
    </ul>
  );
}
