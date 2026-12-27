/**
 * Messagerie et agenda (issue #51, décision D20) : le modèle commun que l'interface et les outils
 * de l'agent partagent, indépendant des connecteurs (IMAP/SMTP, CalDAV).
 */

export interface MailState {
  /** IMAP and SMTP are set, with an address. */
  readonly configured: boolean;
  readonly address: string;
  /** A CalDAV calendar is set. */
  readonly calendar: boolean;
  /** Thunderbird is installed on this computer. */
  readonly thunderbird: boolean;
}

export interface MailFolder {
  readonly path: string;
  readonly name: string;
  /** `\Inbox`, `\Sent`, `\Drafts`, `\Trash`, `\Junk` or `\Archive`, when the server says so. */
  readonly specialUse?: string;
}

export interface MailAddress {
  readonly name: string;
  readonly address: string;
}

export interface MailSummary {
  readonly folder: string;
  readonly uid: number;
  readonly subject: string;
  readonly from: MailAddress[];
  /** ISO date. */
  readonly date: string;
  readonly seen: boolean;
  readonly flagged: boolean;
}

export interface MailAttachment {
  readonly filename: string;
  readonly contentType: string;
  readonly size: number;
}

export interface MailMessage extends MailSummary {
  readonly messageId: string;
  readonly to: MailAddress[];
  readonly cc: MailAddress[];
  /** The text of the message; an HTML-only message is converted to text. */
  readonly text: string;
  readonly attachments: MailAttachment[];
  /** Message-IDs this one answers, for a reply. */
  readonly references: string[];
}

export interface MailDraft {
  readonly to: string[];
  readonly cc: string[];
  readonly subject: string;
  readonly text: string;
  /** The Message-ID answered. */
  readonly inReplyTo?: string;
  readonly references?: string[];
}

export interface CalendarEvent {
  readonly uid: string;
  readonly summary: string;
  /** ISO date-time, or YYYY-MM-DD for a whole day. */
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
  readonly location?: string;
  readonly description?: string;
}

export interface MailListOptions {
  readonly folder: string;
  /** Words looked up in the subject, the senders and the text. */
  readonly query?: string;
  readonly limit?: number;
}

export const MAIL_LIST_LIMIT = 200;
export const MAIL_RECIPIENTS_MAX = 50;
export const MAIL_TEXT_MAX = 200_000;

const ADDRESS = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

export function isMailAddress(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && ADDRESS.test(value);
}

/** Reads a draft from untrusted input; throws with the first wrong field. */
export function parseMailDraft(raw: unknown): MailDraft {
  if (typeof raw !== "object" || raw === null) throw new Error("draft");
  const value = raw as Record<string, unknown>;
  const list = (field: unknown, name: string): string[] => {
    const items = Array.isArray(field)
      ? field
      : typeof field === "string" && field.trim()
        ? field.split(/[,;]/)
        : [];
    const addresses = items.map((item) => (typeof item === "string" ? item.trim() : item));
    if (addresses.length > MAIL_RECIPIENTS_MAX || !addresses.every(isMailAddress)) {
      throw new Error(name);
    }
    return addresses as string[];
  };
  const to = list(value.to, "to");
  if (to.length === 0) throw new Error("to");
  const cc = list(value.cc, "cc");
  const subject = typeof value.subject === "string" ? value.subject.replace(/[\r\n]+/g, " ") : "";
  if (subject.length > 998) throw new Error("subject");
  const text = typeof value.text === "string" ? value.text : "";
  if (text.length > MAIL_TEXT_MAX) throw new Error("text");
  const messageId = (field: unknown) =>
    typeof field === "string" && /^<[^\s<>]+>$/.test(field) ? field : undefined;
  const inReplyTo = messageId(value.inReplyTo);
  const references = Array.isArray(value.references)
    ? value.references.map(messageId).filter((item): item is string => item !== undefined)
    : [];
  return {
    to,
    cc,
    subject,
    text,
    ...(inReplyTo ? { inReplyTo } : {}),
    ...(references.length ? { references: references.slice(-20) } : {}),
  };
}

/** "Re: " once, as mail clients do. */
export function replySubject(subject: string): string {
  return /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`;
}
