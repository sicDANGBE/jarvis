import { useEffect, useRef, useState, type ReactNode } from "react";
import type { UsageReport, UsageTotals } from "../../../contracts/account";
import { useTranslation, type MessageKey } from "../../i18n";
import { formatTokens } from "../conversation/context-meter";

const LIMIT_KEY = "jarvis.usage-daily-limit";
const ALERTED_KEY = "jarvis.usage-alerted-day";

function readLimit(): number {
  const value = Number(localStorage.getItem(LIMIT_KEY));
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

const tokensOf = (totals: UsageTotals): number => totals.input + totals.output;

function projectName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/** The Usage window (issues #49 and #77), computed on this computer from Pi's sessions. */
export function UsageContent({ budget }: { readonly budget: ReactNode }) {
  const { t, locale } = useTranslation();
  const [report, setReport] = useState<UsageReport | undefined>();
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(readLimit);
  useEffect(() => {
    let active = true;
    window.piApp
      ?.getUsageReport()
      .then((next) => {
        if (active) setReport(next);
      })
      .catch(() => setFailed(true));
    return () => {
      active = false;
    };
  }, []);
  if (failed) return <p>{t("account.usage.failed")}</p>;
  if (!report) return <p>{t("account.usage.loading")}</p>;
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  // A model without a price is named as such, never counted as free.
  const cost = ({ costUsd, unpriced, replies }: UsageTotals): string => {
    if (replies === 0) return "—";
    if (unpriced === 0) return money.format(costUsd);
    if (costUsd === 0) return t("account.usage.noPrice");
    return t("account.usage.partialPrice", { cost: money.format(costUsd), count: unpriced });
  };
  const periods: readonly { readonly label: MessageKey; readonly totals: UsageTotals }[] = [
    { label: "account.usage.today", totals: report.today },
    { label: "account.usage.week", totals: report.last7Days },
    { label: "account.usage.month", totals: report.last30Days },
  ];
  const breakdown = (
    title: MessageKey,
    rows: readonly { readonly key: string; readonly label: string; readonly totals: UsageTotals }[],
  ) =>
    rows.length > 0 ? (
      <>
        <h3 className="account-dialog__subtitle">{t(title)}</h3>
        <table className="account-table">
          <tbody>
            {rows.map(({ key, label, totals }) => (
              <tr key={key}>
                <th scope="row" title={key}>
                  {label}
                </th>
                <td>{totals.replies}</td>
                <td>{`${formatTokens(totals.input)} / ${formatTokens(totals.output)}`}</td>
                <td>{cost(totals)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    ) : null;
  return (
    <>
      {budget}
      <p className="account-dialog__note">{t("account.usage.description")}</p>
      <table className="account-table" data-testid="usage-table">
        <thead>
          <tr>
            <th scope="col">{t("account.usage.period")}</th>
            <th scope="col">{t("account.usage.replies")}</th>
            <th scope="col">{t("account.usage.tokens")}</th>
            <th scope="col">{t("account.usage.cache")}</th>
            <th scope="col">{t("account.usage.cost")}</th>
          </tr>
        </thead>
        <tbody>
          {periods.map(({ label, totals }) => (
            <tr key={label}>
              <th scope="row">{t(label)}</th>
              <td>{totals.replies}</td>
              <td>{`${formatTokens(totals.input)} / ${formatTokens(totals.output)}`}</td>
              <td>{formatTokens(totals.cacheRead)}</td>
              <td>{cost(totals)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <DailyTokens days={report.byDay} />
      {breakdown(
        "account.usage.byModel",
        report.byModel.map((row) => ({ key: row.model, label: row.model, totals: row })),
      )}
      {breakdown(
        "account.usage.byProject",
        report.byProject.map((row) => ({
          key: row.project,
          label: row.project === "?" ? t("account.usage.unknownProject") : projectName(row.project),
          totals: row,
        })),
      )}
      <label className="usage-limit">
        <span>{t("account.usage.limit")}</span>
        <input
          aria-label={t("account.usage.limit")}
          className="settings-search"
          min={0}
          step={10_000}
          type="number"
          value={limit}
          onChange={(event) => {
            const next = Math.max(0, Math.round(Number(event.currentTarget.value) || 0));
            setLimit(next);
            localStorage.setItem(LIMIT_KEY, String(next));
            localStorage.removeItem(ALERTED_KEY);
          }}
        />
        <span>{t("account.usage.limit.unit")}</span>
      </label>
    </>
  );
}

/** One bar a day; the figure is in each bar's title and in the list read aloud. */
function DailyTokens({ days }: { readonly days: UsageReport["byDay"] }) {
  const { t, locale } = useTranslation();
  const max = Math.max(...days.map(tokensOf));
  if (max === 0) return null;
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const label = (day: string) => date.format(new Date(`${day}T12:00:00`));
  return (
    <>
      <h3 className="account-dialog__subtitle">{t("account.usage.byDay")}</h3>
      <ol className="usage-days" data-testid="usage-days">
        {days.map((day, index) => {
          const text = `${label(day.day)} : ${formatTokens(tokensOf(day))}`;
          return (
            <li key={day.day} title={text}>
              <span className="sr-only">{text}</span>
              <span
                aria-hidden="true"
                className="usage-days__bar"
                data-today={index === days.length - 1 ? "" : undefined}
                style={{ height: `${(tokensOf(day) / max) * 100}%` }}
              />
            </li>
          );
        })}
      </ol>
      <div aria-hidden="true" className="usage-days__axis">
        <span>{days[0] ? label(days[0].day) : ""}</span>
        <span>{t("account.usage.today")}</span>
      </div>
    </>
  );
}

/** Once a day, after a run that takes the user above the threshold they chose. */
export function UsageAlert({ running }: { readonly running: boolean }) {
  const { t } = useTranslation();
  const [alert, setAlert] = useState<{ tokens: number; limit: number } | undefined>();
  const wasRunning = useRef(running);
  useEffect(() => {
    const finished = wasRunning.current && !running;
    wasRunning.current = running;
    const limit = readLimit();
    if (!finished || limit === 0) return;
    const today = new Date().toDateString();
    if (localStorage.getItem(ALERTED_KEY) === today) return;
    window.piApp
      ?.getUsageReport()
      .then((report) => {
        const tokens = tokensOf(report.today);
        if (tokens < limit) return;
        localStorage.setItem(ALERTED_KEY, today);
        setAlert({ tokens, limit });
      })
      .catch((error: unknown) => console.error("[renderer] usage alert failed", error));
  }, [running]);
  if (!alert) return null;
  return (
    <div className="usage-alert" data-testid="usage-alert" role="status">
      <span>
        {t("account.usage.alert", {
          tokens: formatTokens(alert.tokens),
          limit: formatTokens(alert.limit),
        })}
      </span>
      <button
        className="button button--secondary"
        type="button"
        onClick={() => setAlert(undefined)}
      >
        {t("account.usage.alert.dismiss")}
      </button>
    </div>
  );
}
