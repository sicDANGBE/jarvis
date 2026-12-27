import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { PiDesktopApi } from "../../../contracts/ipc";
import {
  replySubject,
  type CalendarEvent,
  type MailAddress,
  type MailDraft,
  type MailFolder,
  type MailMessage,
  type MailState,
  type MailSummary,
} from "../../../contracts/mail";
import { useTranslation, type MessageKey } from "../../i18n";

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
    : String(error);
}

const SPECIAL_NAMES: Readonly<Record<string, MessageKey>> = {
  "\\Inbox": "mail.folder.inbox",
  "\\Sent": "mail.folder.sent",
  "\\Drafts": "mail.folder.drafts",
  "\\Trash": "mail.folder.trash",
  "\\Junk": "mail.folder.junk",
  "\\Archive": "mail.folder.archive",
};

function person(list: readonly MailAddress[]): string {
  return list.map((entry) => entry.name || entry.address).join(", ");
}

function addresses(list: readonly MailAddress[]): string {
  return list
    .map((entry) => (entry.name ? `${entry.name} <${entry.address}>` : entry.address))
    .join(", ");
}

interface ComposeForm {
  readonly to: string;
  readonly cc: string;
  readonly subject: string;
  readonly text: string;
  readonly inReplyTo?: string;
  readonly references?: readonly string[];
}

const EMPTY_FORM: ComposeForm = { to: "", cc: "", subject: "", text: "" };

function draftOf(form: ComposeForm): MailDraft {
  const list = (value: string) =>
    value
      .split(/[,;]/)
      .map((item) => item.trim())
      .filter(Boolean);
  return {
    to: list(form.to),
    cc: list(form.cc),
    subject: form.subject,
    text: form.text,
    ...(form.inReplyTo ? { inReplyTo: form.inReplyTo } : {}),
    ...(form.references?.length ? { references: [...form.references] } : {}),
  };
}

function startOfWeek(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

function localKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

/** The local day of an event: a whole day is already YYYY-MM-DD. */
function dayKey(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localKey(new Date(value));
}

/**
 * Messagerie et agenda (issue #51), à la manière de Thunderbird : dossiers à gauche, liste des
 * messages au-dessus, lecture en dessous ; un onglet Agenda par semaine. Tout passe par le
 * process main (IMAP, SMTP, CalDAV), qui garde le mot de passe et passe par la passerelle réseau.
 */
export function MailPanel({ api }: { readonly api: PiDesktopApi | undefined }) {
  const { t, locale } = useTranslation();
  const [state, setState] = useState<MailState | undefined>();
  const [tab, setTab] = useState<"mail" | "calendar">("mail");
  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [folder, setFolder] = useState("INBOX");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [message, setMessage] = useState<MailMessage | undefined>();
  const [form, setForm] = useState<ComposeForm | undefined>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [week, setWeek] = useState(() => startOfWeek(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);

  useEffect(() => {
    api
      ?.getMailState()
      .then(setState)
      .catch((error: unknown) => setNotice(errorText(error)));
  }, [api]);

  useEffect(() => {
    if (!api || !state?.configured) return;
    api
      .listMailFolders()
      .then(setFolders)
      .catch((error: unknown) => setNotice(errorText(error)));
  }, [api, state?.configured]);

  const refresh = useCallback(() => {
    if (!api || !state?.configured) return;
    setBusy(true);
    api
      .listMail({ folder, ...(search ? { query: search } : {}), limit: 100 })
      .then((list) => {
        setMessages(list);
        setNotice("");
      })
      .catch((error: unknown) => setNotice(errorText(error)))
      .finally(() => setBusy(false));
  }, [api, state?.configured, folder, search]);

  useEffect(refresh, [refresh]);

  useEffect(() => {
    if (!api || !state?.calendar || tab !== "calendar") return;
    const end = new Date(week);
    end.setDate(end.getDate() + 7);
    api
      .listCalendarEvents(week.toISOString(), end.toISOString())
      .then(setEvents)
      .catch((error: unknown) => setNotice(errorText(error)));
  }, [api, state?.calendar, tab, week]);

  const open = (summary: MailSummary) => {
    if (!api) return;
    setForm(undefined);
    api
      .readMail(summary.folder, summary.uid)
      .then((read) => {
        setMessage(read);
        setMessages((list) =>
          list.map((entry) => (entry.uid === read.uid ? { ...entry, seen: true } : entry)),
        );
      })
      .catch((error: unknown) => setNotice(errorText(error)));
  };

  const reply = (read: MailMessage) => {
    const quoted = read.text
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    setForm({
      to: read.from.map((entry) => entry.address).join(", "),
      cc: "",
      subject: replySubject(read.subject),
      text: `\n\n${t("mail.reply.quote", { who: person(read.from) })}\n${quoted}`,
      ...(read.messageId ? { inReplyTo: read.messageId } : {}),
      references: read.references,
    });
  };

  const submit = (event: FormEvent, action: "send" | "draft") => {
    event.preventDefault();
    if (!api || !form) return;
    setBusy(true);
    setNotice("");
    const draft = draftOf(form);
    (action === "send" ? api.sendMail(draft) : api.saveMailDraft(draft))
      .then((result) => {
        setNotice(action === "send" ? t("mail.sent") : t("mail.draftSaved", { folder: result }));
        if (action === "send") setForm(undefined);
      })
      .catch((error: unknown) => setNotice(errorText(error)))
      .finally(() => setBusy(false));
  };

  const thunderbird = (messageId?: string) => {
    api?.openInThunderbird(messageId).catch((error: unknown) => setNotice(errorText(error)));
  };

  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  const dayTitle = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  if (state && !state.configured) {
    return (
      <section className="mail-panel" data-testid="mail-panel" aria-label={t("mail.title")}>
        <p className="mail-empty" data-testid="mail-not-configured">
          {t("mail.notConfigured")}
        </p>
      </section>
    );
  }

  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(week);
    day.setDate(day.getDate() + index);
    return day;
  });

  return (
    <section className="mail-panel" data-testid="mail-panel" aria-label={t("mail.title")}>
      <div className="mail-toolbar">
        <div className="mail-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "mail"}
            onClick={() => setTab("mail")}
          >
            {t("mail.tab.mail")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "calendar"}
            onClick={() => setTab("calendar")}
          >
            {t("mail.tab.calendar")}
          </button>
        </div>
        <button type="button" onClick={() => setForm(EMPTY_FORM)}>
          {t("mail.compose")}
        </button>
        {state?.thunderbird ? (
          <button type="button" onClick={() => thunderbird(message?.messageId)}>
            {t("mail.thunderbird")}
          </button>
        ) : null}
      </div>
      {notice ? (
        <p className="mail-notice" role="status" data-testid="mail-notice">
          {notice}
        </p>
      ) : null}
      {tab === "mail" ? (
        <div className="mail-columns">
          <nav className="mail-folders" aria-label={t("mail.folders")}>
            {folders.map((entry) => (
              <button
                key={entry.path}
                type="button"
                className="mail-folder"
                aria-current={entry.path === folder ? "true" : undefined}
                onClick={() => {
                  setFolder(entry.path);
                  setMessage(undefined);
                }}
              >
                {entry.specialUse && SPECIAL_NAMES[entry.specialUse]
                  ? t(SPECIAL_NAMES[entry.specialUse] as MessageKey)
                  : entry.name}
              </button>
            ))}
          </nav>
          <div className="mail-main">
            <form
              className="mail-search"
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                setSearch(query.trim());
              }}
            >
              <input
                type="search"
                value={query}
                placeholder={t("mail.search")}
                aria-label={t("mail.search")}
                onChange={(event) => setQuery(event.target.value)}
              />
              <button type="button" onClick={refresh} disabled={busy}>
                {t("mail.refresh")}
              </button>
            </form>
            <ul className="mail-list" data-testid="mail-list" aria-busy={busy}>
              {messages.length === 0 && !busy ? (
                <li className="mail-empty">{t("mail.noMessage")}</li>
              ) : null}
              {messages.map((entry) => (
                <li key={entry.uid}>
                  <button
                    type="button"
                    className="mail-row"
                    data-testid="mail-row"
                    data-unread={entry.seen ? undefined : "true"}
                    aria-current={message?.uid === entry.uid ? "true" : undefined}
                    onClick={() => open(entry)}
                  >
                    <span className="mail-row-from">{person(entry.from)}</span>
                    <span className="mail-row-subject">{entry.subject || t("mail.noSubject")}</span>
                    <span className="mail-row-date">
                      {entry.date ? dateTime.format(new Date(entry.date)) : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {form ? (
              <form
                className="mail-compose"
                data-testid="mail-compose"
                onSubmit={(event) => submit(event, "send")}
              >
                {(["to", "cc", "subject"] as const).map((field) => (
                  <label key={field}>
                    <span>{t(`mail.field.${field}`)}</span>
                    <input
                      value={form[field]}
                      onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                    />
                  </label>
                ))}
                <textarea
                  aria-label={t("mail.field.text")}
                  value={form.text}
                  rows={12}
                  onChange={(event) => setForm({ ...form, text: event.target.value })}
                />
                <div className="mail-actions">
                  <button type="submit" disabled={busy}>
                    {t("mail.send")}
                  </button>
                  <button type="button" disabled={busy} onClick={(event) => submit(event, "draft")}>
                    {t("mail.saveDraft")}
                  </button>
                  <button type="button" onClick={() => setForm(undefined)}>
                    {t("mail.cancel")}
                  </button>
                </div>
              </form>
            ) : message ? (
              <article className="mail-reader" data-testid="mail-reader">
                <header>
                  <h3>{message.subject || t("mail.noSubject")}</h3>
                  <p>
                    {t("mail.field.from")} {addresses(message.from)}
                  </p>
                  <p>
                    {t("mail.field.to")} {addresses(message.to)}
                  </p>
                  {message.cc.length ? (
                    <p>
                      {t("mail.field.cc")} {addresses(message.cc)}
                    </p>
                  ) : null}
                  <p>{message.date ? dateTime.format(new Date(message.date)) : ""}</p>
                  <div className="mail-actions">
                    <button type="button" onClick={() => reply(message)}>
                      {t("mail.reply")}
                    </button>
                    {state?.thunderbird && message.messageId ? (
                      <button type="button" onClick={() => thunderbird(message.messageId)}>
                        {t("mail.thunderbird")}
                      </button>
                    ) : null}
                  </div>
                </header>
                {message.attachments.length ? (
                  <ul className="mail-attachments">
                    {message.attachments.map((attachment, index) => (
                      <li key={`${attachment.filename}-${index}`}>
                        {t("mail.attachment", {
                          name: attachment.filename || attachment.contentType,
                          size: Math.max(1, Math.round(attachment.size / 1024)),
                        })}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <pre className="mail-text">{message.text}</pre>
              </article>
            ) : null}
          </div>
        </div>
      ) : state?.calendar ? (
        <div className="mail-calendar" data-testid="mail-calendar">
          <div className="mail-actions">
            <button
              type="button"
              onClick={() => setWeek(new Date(week.getTime() - 7 * 86_400_000))}
            >
              {t("mail.calendar.previous")}
            </button>
            <button type="button" onClick={() => setWeek(startOfWeek(new Date()))}>
              {t("mail.calendar.today")}
            </button>
            <button
              type="button"
              onClick={() => setWeek(new Date(week.getTime() + 7 * 86_400_000))}
            >
              {t("mail.calendar.next")}
            </button>
          </div>
          {days.map((day) => {
            const key = localKey(day);
            const items = events.filter((event) => dayKey(event.start) === key);
            return (
              <section key={key} className="mail-day">
                <h4>{dayTitle.format(day)}</h4>
                {items.length === 0 ? (
                  <p className="mail-empty">{t("mail.calendar.free")}</p>
                ) : (
                  <ul>
                    {items.map((event) => (
                      <li key={`${event.uid}-${event.start}`} data-testid="mail-event">
                        <span className="mail-event-time">
                          {event.allDay
                            ? t("mail.calendar.allDay")
                            : `${time.format(new Date(event.start))} – ${time.format(new Date(event.end))}`}
                        </span>
                        <span className="mail-event-summary">{event.summary}</span>
                        {event.location ? (
                          <span className="mail-event-location">{event.location}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <p className="mail-empty">{t("mail.calendar.none")}</p>
      )}
    </section>
  );
}
