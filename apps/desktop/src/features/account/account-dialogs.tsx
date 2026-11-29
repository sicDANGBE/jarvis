import { useEffect, useRef, useState, type ReactNode } from "react";

import type { AboutInfo, UsageReport, UsageTotals } from "../../../contracts/account";
import { useTranslation, type MessageKey } from "../../i18n";
import { trapDialogFocus } from "../../ui/dialog-focus";
import { formatTokens } from "../conversation/context-meter";
import { RELEASE_NOTES } from "./release-notes";

export type AccountDialogKind = "usage" | "about" | "whatsNew" | "help" | "tutorial";

/** « Nouveautés » opens by itself once after an update, whatever screen is shown (issue #49). */
let releaseNotice: Promise<boolean> | undefined;

export function ReleaseNoticeHost() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let active = true;
    // Asked once per window: the main process records the version as seen on the first call.
    releaseNotice ??= window.piApp?.takeReleaseNotice?.() ?? Promise.resolve(false);
    releaseNotice
      .then((next) => {
        if (active) setShow(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return show ? <AccountDialog kind="whatsNew" onClose={() => setShow(false)} /> : null;
}

/** The account menu's windows (issue #49). */
export function AccountDialog({
  kind,
  onClose,
}: {
  readonly kind: AccountDialogKind;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const titles: Record<AccountDialogKind, MessageKey> = {
    usage: "account.usage.title",
    about: "account.about.title",
    whatsNew: "account.whatsNew.title",
    help: "account.help.title",
    tutorial: "account.tutorial.title",
  };
  const dialog = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    dialog.current?.querySelector<HTMLElement>("button")?.focus();
  }, [kind]);
  return (
    <div
      className="tree-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        aria-label={t(titles[kind])}
        aria-modal="true"
        className="tree-modal tree-modal--compact account-dialog"
        data-testid={`account-dialog-${kind}`}
        role="dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
          if (event.key === "Tab") trapDialogFocus(event, dialog.current);
        }}
      >
        <div className="account-dialog__header">
          <h2 className="tree-modal__title">{t(titles[kind])}</h2>
          <button
            aria-label={t("account.close")}
            className="button button--secondary account-dialog__close"
            type="button"
            onClick={onClose}
          >
            {t("account.close")}
          </button>
        </div>
        <div className="account-dialog__body">
          {kind === "usage" ? <UsageContent /> : null}
          {kind === "about" ? <AboutContent /> : null}
          {kind === "whatsNew" ? <WhatsNewContent /> : null}
          {kind === "help" ? <HelpContent /> : null}
          {kind === "tutorial" ? <TutorialContent onDone={onClose} /> : null}
        </div>
      </div>
    </div>
  );
}

function UsageContent() {
  const { t, locale } = useTranslation();
  const [report, setReport] = useState<UsageReport | undefined>();
  const [failed, setFailed] = useState(false);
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
  const cost = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
  const periods: readonly { readonly label: MessageKey; readonly totals: UsageTotals }[] = [
    { label: "account.usage.today", totals: report.today },
    { label: "account.usage.week", totals: report.last7Days },
    { label: "account.usage.month", totals: report.last30Days },
  ];
  return (
    <>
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
              <td>{totals.costUsd > 0 ? cost.format(totals.costUsd) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {report.byModel.length > 0 ? (
        <>
          <h3 className="account-dialog__subtitle">{t("account.usage.byModel")}</h3>
          <table className="account-table">
            <tbody>
              {report.byModel.map((row) => (
                <tr key={row.model}>
                  <th scope="row">{row.model}</th>
                  <td>{row.replies}</td>
                  <td>{`${formatTokens(row.input)} / ${formatTokens(row.output)}`}</td>
                  <td>{row.costUsd > 0 ? cost.format(row.costUsd) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </>
  );
}

function AboutContent() {
  const { t } = useTranslation();
  const [about, setAbout] = useState<AboutInfo | undefined>();
  useEffect(() => {
    window.piApp?.getAboutInfo().then(setAbout).catch(console.error);
  }, []);
  if (!about) return null;
  const rows: readonly [string, string][] = [
    [t("account.about.version"), about.version],
    ["Pi", about.pi],
    ["Electron", about.electron],
    ["Chromium", about.chrome],
    ["Node.js", about.node],
    [t("account.about.license"), about.license],
  ];
  return (
    <>
      <p className="account-dialog__note">{t("account.about.description")}</p>
      <dl className="account-facts" data-testid="about-facts">
        {rows.map(([label, value]) => (
          <Fact key={label} label={label} value={value} />
        ))}
      </dl>
      <p className="account-dialog__note">{t("account.about.privacy")}</p>
    </>
  );
}

function WhatsNewContent() {
  const { t, locale } = useTranslation();
  return (
    <>
      {RELEASE_NOTES.map((note) => (
        <section key={note.version} className="account-release">
          <h3 className="account-dialog__subtitle">
            {t("account.whatsNew.version", { version: note.version, date: note.date })}
          </h3>
          <ul>
            {note.items[locale].map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

const HELP_TOPICS: readonly { readonly title: MessageKey; readonly body: MessageKey }[] = [
  { title: "account.help.startTitle", body: "account.help.startBody" },
  { title: "account.help.filesTitle", body: "account.help.filesBody" },
  { title: "account.help.secretsTitle", body: "account.help.secretsBody" },
  { title: "account.help.networkTitle", body: "account.help.networkBody" },
  { title: "account.help.contactTitle", body: "account.help.contactBody" },
];

function HelpContent() {
  const { t } = useTranslation();
  return (
    <>
      {HELP_TOPICS.map((topic) => (
        <section key={topic.title} className="account-release">
          <h3 className="account-dialog__subtitle">{t(topic.title)}</h3>
          <p className="account-dialog__note">{t(topic.body)}</p>
        </section>
      ))}
    </>
  );
}

const TUTORIAL_STEPS: readonly { readonly title: MessageKey; readonly body: MessageKey }[] = [
  { title: "account.tutorial.step1Title", body: "account.tutorial.step1Body" },
  { title: "account.tutorial.step2Title", body: "account.tutorial.step2Body" },
  { title: "account.tutorial.step3Title", body: "account.tutorial.step3Body" },
  { title: "account.tutorial.step4Title", body: "account.tutorial.step4Body" },
];

function TutorialContent({ onDone }: { readonly onDone: () => void }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const step = TUTORIAL_STEPS[index]!;
  const last = index === TUTORIAL_STEPS.length - 1;
  return (
    <>
      <p className="account-dialog__step">
        {t("account.tutorial.progress", { step: index + 1, total: TUTORIAL_STEPS.length })}
      </p>
      <h3 className="account-dialog__subtitle">{t(step.title)}</h3>
      <p className="account-dialog__note">{t(step.body)}</p>
      <div className="project-dialog__actions">
        <button
          className="button button--secondary"
          disabled={index === 0}
          type="button"
          onClick={() => setIndex(index - 1)}
        >
          {t("account.tutorial.previous")}
        </button>
        <button
          className="button button--primary"
          type="button"
          onClick={() => (last ? onDone() : setIndex(index + 1))}
        >
          {last ? t("account.tutorial.finish") : t("account.tutorial.next")}
        </button>
      </div>
    </>
  );
}

function Fact({ label, value }: { readonly label: string; readonly value: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}
