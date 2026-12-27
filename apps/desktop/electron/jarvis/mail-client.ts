/**
 * Connecteurs de messagerie (issue #51, décision D20) : IMAP pour lire, chercher et ranger les
 * brouillons, SMTP pour envoyer. Une connexion par opération ; chacune passe par la passerelle
 * réseau du process main (interception de `net.Socket.connect`), qui avertit l'utilisateur.
 */
import { ImapFlow, type ListResponse } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";

import type {
  MailAddress,
  MailDraft,
  MailFolder,
  MailListOptions,
  MailMessage,
  MailSummary,
} from "../../contracts/mail";
import { MAIL_LIST_LIMIT } from "../../contracts/mail";

export interface MailAccount {
  /** imaps://host:993, or imap://host:143 (STARTTLS when the server offers it). */
  readonly imap: string;
  /** smtps://host:465, or smtp://host:587 (STARTTLS when the server offers it). */
  readonly smtp: string;
  readonly username: string;
  readonly password: string;
  readonly address: string;
}

const TIMEOUT_MS = 20_000;
const SPECIAL_USES = ["\\Inbox", "\\Sent", "\\Drafts", "\\Trash", "\\Junk", "\\Archive"];

function endpoint(url: string, secureProtocol: string, defaults: [number, number]) {
  const parsed = new URL(url);
  const secure = parsed.protocol === `${secureProtocol}:`;
  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ""),
    port: parsed.port ? Number(parsed.port) : secure ? defaults[0] : defaults[1],
    secure,
  };
}

async function withImap<T>(account: MailAccount, run: (client: ImapFlow) => Promise<T>) {
  const client = new ImapFlow({
    ...endpoint(account.imap, "imaps", [993, 143]),
    auth: { user: account.username, pass: account.password },
    logger: false,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 3,
  });
  client.on("error", () => undefined);
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

export async function listFolders(account: MailAccount): Promise<MailFolder[]> {
  return withImap(account, async (client) => {
    const folders = await client.list();
    return folders
      .filter((folder) => !folder.flags.has("\\Noselect"))
      .map((folder) => ({
        path: folder.path,
        name: folder.name,
        ...(folder.specialUse && SPECIAL_USES.includes(folder.specialUse)
          ? { specialUse: folder.specialUse }
          : {}),
      }))
      .sort((a, b) => folderRank(a) - folderRank(b) || a.path.localeCompare(b.path));
  });
}

function folderRank(folder: MailFolder): number {
  const rank = folder.specialUse ? SPECIAL_USES.indexOf(folder.specialUse) : -1;
  return rank === -1 ? SPECIAL_USES.length : rank;
}

function addresses(value: { name?: string; address?: string }[] | undefined): MailAddress[] {
  return (value ?? []).map((entry) => ({ name: entry.name ?? "", address: entry.address ?? "" }));
}

/** Newest first; with a query, the server's full-text search (subject, senders, text). */
export async function listMessages(
  account: MailAccount,
  options: MailListOptions,
): Promise<MailSummary[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), MAIL_LIST_LIMIT);
  return withImap(account, async (client) => {
    const lock = await client.getMailboxLock(options.folder, { readOnly: true });
    try {
      const mailbox = client.mailbox;
      const exists = mailbox ? mailbox.exists : 0;
      if (exists === 0) return [];
      let range: string | number[];
      let byUid = false;
      if (options.query?.trim()) {
        const found = await client.search({ text: options.query.trim() }, { uid: true });
        const uids = (found || []).sort((a, b) => b - a).slice(0, limit);
        if (uids.length === 0) return [];
        range = uids;
        byUid = true;
      } else {
        range = `${Math.max(1, exists - limit + 1)}:*`;
      }
      const summaries: MailSummary[] = [];
      for await (const message of client.fetch(
        range,
        { uid: true, envelope: true, flags: true, internalDate: true },
        { uid: byUid },
      )) {
        const envelope = message.envelope;
        const date = envelope?.date ?? message.internalDate;
        summaries.push({
          folder: options.folder,
          uid: message.uid,
          subject: envelope?.subject ?? "",
          from: addresses(envelope?.from),
          date: date ? new Date(date).toISOString() : "",
          seen: message.flags?.has("\\Seen") ?? false,
          flagged: message.flags?.has("\\Flagged") ?? false,
        });
      }
      return summaries.sort((a, b) => b.uid - a.uid);
    } finally {
      lock.release();
    }
  });
}

function parsedAddresses(value: AddressObject | AddressObject[] | undefined): MailAddress[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((entry) => addresses(entry.value));
}

export async function readMessage(
  account: MailAccount,
  folder: string,
  uid: number,
  markSeen: boolean,
): Promise<MailMessage> {
  return withImap(account, async (client) => {
    const lock = await client.getMailboxLock(folder, { readOnly: !markSeen });
    try {
      const message = await client.fetchOne(
        String(uid),
        { uid: true, source: true, flags: true, internalDate: true },
        { uid: true },
      );
      if (!message || !message.source) throw new Error(`message ${uid} not found in ${folder}`);
      if (markSeen && !message.flags?.has("\\Seen")) {
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      }
      const parsed = await simpleParser(message.source, { skipImageLinks: true });
      const references = parsed.references
        ? Array.isArray(parsed.references)
          ? parsed.references
          : parsed.references.split(/\s+/)
        : [];
      const date = parsed.date ?? message.internalDate;
      return {
        folder,
        uid,
        messageId: parsed.messageId ?? "",
        subject: parsed.subject ?? "",
        from: parsedAddresses(parsed.from),
        to: parsedAddresses(parsed.to),
        cc: parsedAddresses(parsed.cc),
        date: date ? new Date(date).toISOString() : "",
        seen: markSeen || (message.flags?.has("\\Seen") ?? false),
        flagged: message.flags?.has("\\Flagged") ?? false,
        text: parsed.text?.trim() || (parsed.html ? htmlToText(parsed.html) : ""),
        attachments: parsed.attachments.map((attachment) => ({
          filename: attachment.filename ?? "",
          contentType: attachment.contentType,
          size: attachment.size,
        })),
        references: [
          ...references.filter(Boolean),
          ...(parsed.messageId ? [parsed.messageId] : []),
        ],
      };
    } finally {
      lock.release();
    }
  });
}

function mailOptions(account: MailAccount, draft: MailDraft) {
  return {
    from: account.address,
    to: draft.to,
    ...(draft.cc.length ? { cc: draft.cc } : {}),
    subject: draft.subject,
    text: draft.text,
    ...(draft.inReplyTo ? { inReplyTo: draft.inReplyTo } : {}),
    ...(draft.references?.length ? { references: draft.references } : {}),
  };
}

async function compose(account: MailAccount, draft: MailDraft): Promise<Buffer> {
  return new MailComposer(mailOptions(account, draft)).compile().build();
}

async function specialFolder(client: ImapFlow, use: string, fallback: string): Promise<string> {
  const folders: ListResponse[] = await client.list();
  return folders.find((folder) => folder.specialUse === use)?.path ?? fallback;
}

/** Saved in the account's Drafts folder, where Thunderbird and webmails find it too. */
export async function saveDraft(account: MailAccount, draft: MailDraft): Promise<string> {
  const raw = await compose(account, draft);
  return withImap(account, async (client) => {
    const folder = await specialFolder(client, "\\Drafts", "Drafts");
    await client.append(folder, raw, ["\\Draft", "\\Seen"]);
    return folder;
  });
}

/** Sends through SMTP, then keeps a copy in the Sent folder when the server has one. */
export async function sendMail(account: MailAccount, draft: MailDraft): Promise<string> {
  const transport = nodemailer.createTransport({
    ...endpoint(account.smtp, "smtps", [465, 587]),
    auth: { user: account.username, pass: account.password },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 3,
    logger: false,
  });
  try {
    const info = await transport.sendMail(mailOptions(account, draft));
    const raw = await compose(account, { ...draft });
    await withImap(account, async (client) => {
      const folder = await specialFolder(client, "\\Sent", "");
      if (folder) await client.append(folder, raw, ["\\Seen"]);
    }).catch(() => undefined);
    return info.messageId;
  } finally {
    transport.close();
  }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
  ecirc: "ê",
  ocirc: "ô",
  ucirc: "û",
  euro: "€",
};

/** Text of an HTML-only message: no image, no link loaded, nothing run. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (entity, name: string) => ENTITIES[name.toLowerCase()] ?? entity)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
