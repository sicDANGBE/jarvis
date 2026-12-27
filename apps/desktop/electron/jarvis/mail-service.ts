/**
 * Messagerie et agenda de l'utilisateur (issue #51, décision D20), pour l'interface et les outils
 * de l'agent : réglages gérés (`mail.*`), mot de passe dans le coffre, entrées validées ici.
 */
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import path from "node:path";

import {
  MAIL_LIST_LIMIT,
  parseMailDraft,
  type CalendarEvent,
  type MailDraft,
  type MailFolder,
  type MailMessage,
  type MailState,
  type MailSummary,
} from "../../contracts/mail";
import { createCalendarEvent, listCalendarEvents, type NewCalendarEvent } from "./caldav";
import {
  listFolders,
  listMessages,
  readMessage,
  saveDraft,
  sendMail,
  type MailAccount,
} from "./mail-client";

export interface MailSettings {
  readonly imap: string;
  readonly smtp: string;
  readonly caldav: string;
  readonly username: string;
  readonly address: string;
  /** Name of the password in the vault. */
  readonly secret: string;
}

export interface MailServiceOptions {
  readonly settings: () => MailSettings;
  readonly secret: (name: string) => Promise<string | undefined>;
  readonly t: (
    key:
      | "mail.notConfigured"
      | "mail.noCalendar"
      | "mail.secretMissing"
      | "mail.invalid"
      | "mail.noThunderbird",
    values?: Record<string, string>,
  ) => string;
  /** Overrides the search of the Thunderbird program, for tests. */
  readonly thunderbird?: () => string | undefined;
}

const THUNDERBIRD_PATHS = [
  "/var/lib/flatpak/exports/bin/org.mozilla.Thunderbird",
  "/snap/bin/thunderbird",
  "/Applications/Thunderbird.app/Contents/MacOS/thunderbird",
];
const MAX_RANGE_DAYS = 400;

function findThunderbird(): string | undefined {
  const names = process.platform === "win32" ? ["thunderbird.exe"] : ["thunderbird"];
  const home = process.env.HOME ?? "";
  const candidates = [
    ...(process.env.PATH ?? "")
      .split(path.delimiter)
      .filter(Boolean)
      .flatMap((dir) => names.map((name) => path.join(dir, name))),
    ...THUNDERBIRD_PATHS,
    ...(home ? [path.join(home, ".local/share/flatpak/exports/bin/org.mozilla.Thunderbird")] : []),
  ];
  return candidates.find((candidate) => {
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

export class MailService {
  private thunderbirdPath: string | undefined | null = null;

  constructor(private readonly options: MailServiceOptions) {}

  private thunderbird(): string | undefined {
    if (this.thunderbirdPath === null) {
      this.thunderbirdPath = (this.options.thunderbird ?? findThunderbird)();
    }
    return this.thunderbirdPath;
  }

  state(): MailState {
    const settings = this.options.settings();
    return {
      configured: Boolean(settings.imap && settings.smtp && settings.address),
      address: settings.address,
      calendar: Boolean(settings.caldav),
      thunderbird: this.thunderbird() !== undefined,
    };
  }

  private async credentials(): Promise<{ settings: MailSettings; password: string }> {
    const settings = this.options.settings();
    const password = settings.secret ? await this.options.secret(settings.secret) : undefined;
    if (settings.secret && password === undefined) {
      throw new Error(this.options.t("mail.secretMissing", { name: settings.secret }));
    }
    return { settings, password: password ?? "" };
  }

  private async account(): Promise<MailAccount> {
    if (!this.state().configured) throw new Error(this.options.t("mail.notConfigured"));
    const { settings, password } = await this.credentials();
    return {
      imap: settings.imap,
      smtp: settings.smtp,
      username: settings.username || settings.address,
      password,
      address: settings.address,
    };
  }

  private invalid(field: string): Error {
    return new Error(this.options.t("mail.invalid", { field }));
  }

  private folderOf(raw: unknown): string {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > 500 || /[\r\n\0]/.test(raw)) {
      throw this.invalid("folder");
    }
    return raw;
  }

  async folders(): Promise<MailFolder[]> {
    return listFolders(await this.account());
  }

  async list(raw: unknown): Promise<MailSummary[]> {
    const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const folder = this.folderOf(value.folder ?? "INBOX");
    const query = typeof value.query === "string" ? value.query.slice(0, 200) : undefined;
    const limit =
      typeof value.limit === "number" && Number.isInteger(value.limit)
        ? Math.min(Math.max(value.limit, 1), MAIL_LIST_LIMIT)
        : 50;
    return listMessages(await this.account(), { folder, limit, ...(query ? { query } : {}) });
  }

  async read(rawFolder: unknown, rawUid: unknown, markSeen = true): Promise<MailMessage> {
    const folder = this.folderOf(rawFolder);
    if (typeof rawUid !== "number" || !Number.isInteger(rawUid) || rawUid <= 0) {
      throw this.invalid("uid");
    }
    return readMessage(await this.account(), folder, rawUid, markSeen);
  }

  draft(raw: unknown): MailDraft {
    try {
      return parseMailDraft(raw);
    } catch (error) {
      throw this.invalid(error instanceof Error ? error.message : "draft");
    }
  }

  /** Returns the folder the draft was saved in. */
  async saveDraft(raw: unknown): Promise<string> {
    const draft = this.draft(raw);
    return saveDraft(await this.account(), draft);
  }

  /** Callers have the user's go-ahead: the Send button, or the agent's confirmed request. */
  async send(raw: unknown): Promise<string> {
    const draft = this.draft(raw);
    return sendMail(await this.account(), draft);
  }

  private async calendarAccount() {
    const { settings, password } = await this.credentials();
    if (!settings.caldav) throw new Error(this.options.t("mail.noCalendar"));
    return { url: settings.caldav, username: settings.username || settings.address, password };
  }

  async events(rawFrom: unknown, rawTo: unknown): Promise<CalendarEvent[]> {
    const from = new Date(typeof rawFrom === "string" ? rawFrom : Number.NaN);
    const to = new Date(typeof rawTo === "string" ? rawTo : Number.NaN);
    if (Number.isNaN(from.getTime())) throw this.invalid("from");
    if (
      Number.isNaN(to.getTime()) ||
      to <= from ||
      to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000
    ) {
      throw this.invalid("to");
    }
    return listCalendarEvents(await this.calendarAccount(), from, to);
  }

  event(raw: unknown): NewCalendarEvent {
    const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const text = (field: unknown, max: number) =>
      typeof field === "string" && field.trim() ? field.trim().slice(0, max) : undefined;
    const summary = text(value.summary, 300);
    if (!summary) throw this.invalid("summary");
    const start = new Date(typeof value.start === "string" ? value.start : Number.NaN);
    const end = new Date(typeof value.end === "string" ? value.end : Number.NaN);
    if (Number.isNaN(start.getTime())) throw this.invalid("start");
    if (Number.isNaN(end.getTime()) || end <= start) throw this.invalid("end");
    const attendees = Array.isArray(value.attendees) ? value.attendees : [];
    let parsedAttendees: string[] = [];
    if (attendees.length) {
      try {
        parsedAttendees = parseMailDraft({ to: attendees }).to;
      } catch {
        throw this.invalid("attendees");
      }
    }
    const location = text(value.location, 300);
    const description = text(value.description, 5000);
    return {
      summary,
      start: start.toISOString(),
      end: end.toISOString(),
      ...(location ? { location } : {}),
      ...(description ? { description } : {}),
      ...(parsedAttendees.length ? { attendees: parsedAttendees } : {}),
    };
  }

  /** Callers have the user's go-ahead, as for send. */
  async createEvent(raw: unknown): Promise<CalendarEvent> {
    const event = this.event(raw);
    return createCalendarEvent(await this.calendarAccount(), event);
  }

  /** Opens Thunderbird, on the message when its Message-ID is given. */
  openInThunderbird(rawMessageId: unknown): void {
    const program = this.thunderbird();
    if (!program) throw new Error(this.options.t("mail.noThunderbird"));
    const messageId =
      typeof rawMessageId === "string" && /^<[^\s<>]+>$/.test(rawMessageId)
        ? rawMessageId.slice(1, -1)
        : undefined;
    const child = spawn(program, messageId ? [`mid:${messageId}`] : ["-mail"], {
      detached: true,
      stdio: "ignore",
    });
    child.on("error", () => undefined);
    child.unref();
  }
}
