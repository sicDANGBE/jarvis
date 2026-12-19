import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { SessionTurnStats } from "../../../contracts/timeline-types";
import { useTranslation } from "../../i18n";
import { formatTokens } from "./context-meter";
import { formatWorkedDuration } from "./timeline-item";
import type { TimelineRow } from "./timeline-layout";

const PREVIEW_LENGTH = 140;

interface Marker {
  readonly rowId: string;
  readonly ids: readonly string[];
  readonly ordinal: number;
  readonly preview: string;
  /** Position along the rail, 0 (top of the thread) to 1 (bottom). */
  readonly position: number;
}

/**
 * One mark per user message on the right of the thread (issue #24): the marks follow the laid-out
 * position of each message, a hover shows the prompt and the turn's statistics, a click scrolls
 * to the message. A track shows the part of the thread on screen and the message being read;
 * buttons and the arrow keys go to the previous or next message.
 */
export function NavigationRail({
  layout,
  totalHeight,
  onNavigate,
  loadTurnStats,
}: {
  readonly layout: readonly TimelineRow[];
  readonly totalHeight: number;
  readonly onNavigate: (rowId: string) => void;
  readonly loadTurnStats?: () => Promise<readonly SessionTurnStats[]>;
}) {
  const { t, locale } = useTranslation();
  const markers = useMemo(() => {
    const result: Marker[] = [];
    for (const row of layout) {
      const item = row.item;
      if (item.kind !== "message" || item.role !== "user") continue;
      result.push({
        rowId: item.id,
        ids: item.sourceMessageId ? [item.sourceMessageId, item.id] : [item.id],
        ordinal: result.length,
        preview: previewOf(item.text),
        position: totalHeight > 0 ? Math.min(1, row.top / totalHeight) : 0,
      });
    }
    return result;
  }, [layout, totalHeight]);
  const navRef = useRef<HTMLElement | null>(null);
  const [view, setView] = useState({ top: 0, height: 1 });
  useEffect(() => {
    const pane = navRef.current?.parentElement?.querySelector<HTMLElement>(
      '[data-testid="timeline-pane"]',
    );
    if (!pane) return undefined;
    const update = () => {
      const extent = Math.max(pane.scrollHeight, 1);
      setView({ top: pane.scrollTop / extent, height: Math.min(1, pane.clientHeight / extent) });
    };
    update();
    pane.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(pane);
    return () => {
      pane.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [markers.length, totalHeight]);
  // The message being read: the last one that starts above the upper third of the screen.
  const reading = useMemo(() => {
    const line = view.top + view.height / 3;
    let index = 0;
    markers.forEach((marker, at) => {
      if (marker.position <= line) index = at;
    });
    return index;
  }, [markers, view]);
  const markerButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const [hovered, setHovered] = useState<Marker | undefined>();
  const [stats, setStats] = useState<readonly SessionTurnStats[] | undefined>();
  const request = useRef(0);

  const show = useCallback(
    (marker: Marker) => {
      setHovered(marker);
      if (!loadTurnStats) return;
      // Refreshed on every hover: the last turn's numbers grow while it runs.
      const id = ++request.current;
      loadTurnStats()
        .then((next) => {
          if (request.current === id) setStats(next);
        })
        .catch(() => undefined);
    },
    [loadTurnStats],
  );

  if (markers.length < 2) return null;
  const turn = hovered ? statsFor(hovered, stats, markers.length) : undefined;
  const cost = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  });
  return (
    <nav
      aria-label={t("conversation.rail.label")}
      className="navigation-rail"
      data-testid="navigation-rail"
      ref={navRef}
      onMouseLeave={() => setHovered(undefined)}
    >
      <button
        aria-label={t("conversation.rail.previous")}
        className="navigation-rail__step navigation-rail__step--up"
        data-testid="navigation-previous"
        disabled={reading === 0 && view.top <= 0.001}
        title={t("conversation.rail.previous")}
        type="button"
        onClick={() => {
          const target =
            markers[
              markers[reading] && markers[reading].position < view.top - 0.001
                ? reading
                : Math.max(0, reading - 1)
            ];
          if (target) onNavigate(target.rowId);
        }}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <div className="navigation-rail__track">
        <span
          aria-hidden="true"
          className="navigation-rail__window"
          data-testid="navigation-window"
          style={{ top: `${view.top * 100}%`, height: `${view.height * 100}%` }}
        />
        {markers.map((marker, index) => (
          <button
            key={marker.rowId}
            ref={(element) => {
              markerButtons.current[index] = element;
            }}
            aria-current={index === reading ? "location" : undefined}
            aria-label={t("conversation.rail.goTo", { number: marker.ordinal + 1 })}
            className="navigation-rail__marker"
            data-active={hovered?.rowId === marker.rowId ? "true" : undefined}
            data-testid="navigation-marker"
            style={{ top: `${marker.position * 100}%` }}
            type="button"
            onBlur={() => setHovered(undefined)}
            onClick={() => onNavigate(marker.rowId)}
            onFocus={() => show(marker)}
            onKeyDown={(event) => {
              const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
              if (!step) return;
              event.preventDefault();
              markerButtons.current[
                Math.max(0, Math.min(markers.length - 1, index + step))
              ]?.focus();
            }}
            onMouseEnter={() => show(marker)}
          >
            <span aria-hidden="true" className="navigation-rail__tick" />
          </button>
        ))}
        {hovered ? (
          <div
            className="navigation-rail__card"
            data-testid="navigation-card"
            role="tooltip"
            style={{
              top: `${hovered.position * 100}%`,
              // Kept inside the thread near its top and bottom ends.
              transform: `translateY(${-Math.round(Math.min(1, Math.max(0, (hovered.position - 0.1) / 0.8)) * 100)}%)`,
            }}
          >
            <p className="navigation-rail__title">
              {t("conversation.rail.message", { number: hovered.ordinal + 1 })}
            </p>
            <p className="navigation-rail__preview">{hovered.preview}</p>
            {turn ? (
              <dl className="navigation-rail__stats">
                {turn.model ? (
                  <Stat label={t("conversation.rail.model")} value={turn.model} />
                ) : null}
                {turn.durationMs !== undefined ? (
                  <Stat
                    label={t("conversation.rail.duration")}
                    value={formatWorkedDuration(turn.durationMs)}
                  />
                ) : null}
                <Stat
                  label={t("conversation.rail.tokens")}
                  value={`${formatTokens(turn.tokens.input)} / ${formatTokens(turn.tokens.output)}`}
                />
                <Stat
                  label={t("conversation.rail.cache")}
                  value={`${formatTokens(turn.tokens.cacheRead)} / ${formatTokens(turn.tokens.cacheWrite)}`}
                />
                <Stat label={t("conversation.rail.tools")} value={String(turn.toolCalls)} />
                {turn.costUsd > 0 ? (
                  <Stat label={t("conversation.rail.cost")} value={cost.format(turn.costUsd)} />
                ) : null}
              </dl>
            ) : stats ? (
              <p className="navigation-rail__empty">{t("conversation.rail.noStats")}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      <button
        aria-label={t("conversation.rail.next")}
        className="navigation-rail__step navigation-rail__step--down"
        data-testid="navigation-next"
        disabled={reading >= markers.length - 1}
        title={t("conversation.rail.next")}
        type="button"
        onClick={() => {
          const target = markers[reading + 1];
          if (target) onNavigate(target.rowId);
        }}
      >
        <span aria-hidden="true">›</span>
      </button>
    </nav>
  );
}

function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function previewOf(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH - 1)}…` : flat;
}

/**
 * By the persisted id when the row has one, else by rank counted from the end: after a
 * compaction the thread shows only the latest user messages, the stats cover them all.
 */
function statsFor(
  marker: Marker,
  stats: readonly SessionTurnStats[] | undefined,
  markerCount: number,
): SessionTurnStats | undefined {
  if (!stats) return undefined;
  const byId = stats.find((turn) => marker.ids.includes(turn.userMessageId));
  if (byId) return byId;
  const index = stats.length - markerCount + marker.ordinal;
  return index >= 0 ? stats[index] : undefined;
}
