/**
 * Agenda CalDAV (issue #51, décision D20) : lire les événements d'un calendrier sur une période et
 * en créer un. Le serveur déplie les répétitions (`expand`), Jarvis n'interprète que des VEVENT
 * simples. `fetch` passe par la passerelle réseau du process main, comme toute connexion.
 */
import { randomUUID } from "node:crypto";

import type { CalendarEvent } from "../../contracts/mail";

export interface CalDavAccount {
  /** The calendar collection, such as https://dav.agence.lan/calendars/anne/travail/. */
  readonly url: string;
  readonly username: string;
  readonly password: string;
}

export interface NewCalendarEvent {
  readonly summary: string;
  /** ISO date-times. */
  readonly start: string;
  readonly end: string;
  readonly location?: string;
  readonly description?: string;
  readonly attendees?: readonly string[];
}

const TIMEOUT_MS = 20_000;

function headers(account: CalDavAccount, extra: Record<string, string>): Record<string, string> {
  const basic = Buffer.from(`${account.username}:${account.password}`).toString("base64");
  return { authorization: `Basic ${basic}`, ...extra };
}

function utcStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

export async function listCalendarEvents(
  account: CalDavAccount,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const range = `start="${utcStamp(from)}" end="${utcStamp(to)}"`;
  const body = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><c:calendar-data><c:expand ${range}/></c:calendar-data></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">
    <c:time-range ${range}/>
  </c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`;
  const response = await fetch(account.url, {
    method: "REPORT",
    headers: headers(account, { depth: "1", "content-type": "application/xml; charset=utf-8" }),
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status !== 207 && !response.ok) {
    throw new Error(`CalDAV ${response.status} ${response.statusText}`);
  }
  const events = calendarDataOf(await response.text()).flatMap(parseEvents);
  return events.sort((a, b) => a.start.localeCompare(b.start));
}

export async function createCalendarEvent(
  account: CalDavAccount,
  event: NewCalendarEvent,
): Promise<CalendarEvent> {
  const uid = `${randomUUID()}@jarvis`;
  const start = new Date(event.start);
  const end = new Date(event.end);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Jarvis//Agenda//FR",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${utcStamp(new Date())}`,
    `DTSTART:${utcStamp(start)}`,
    `DTEND:${utcStamp(end)}`,
    `SUMMARY:${escapeText(event.summary)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
    ...(event.attendees ?? []).map((address) => `ATTENDEE;RSVP=TRUE:mailto:${address}`),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const url = new URL(encodeURIComponent(`${uid}.ics`), withSlash(account.url)).toString();
  const response = await fetch(url, {
    method: "PUT",
    headers: headers(account, {
      "content-type": "text/calendar; charset=utf-8",
      "if-none-match": "*",
    }),
    body: `${lines.map(fold).join("\r\n")}\r\n`,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`CalDAV ${response.status} ${response.statusText}`);
  return {
    uid,
    summary: event.summary,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: false,
    ...(event.location ? { location: event.location } : {}),
    ...(event.description ? { description: event.description } : {}),
  };
}

function withSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

/** The iCalendar texts of a multistatus answer, whatever the namespace prefix. */
export function calendarDataOf(xml: string): string[] {
  const pattern = /<(?:[\w-]+:)?calendar-data\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?calendar-data>/g;
  return [...xml.matchAll(pattern)].map((match) => {
    const inner = match[1] ?? "";
    const cdata = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/.exec(inner);
    return cdata ? (cdata[1] ?? "") : decodeXml(inner);
  });
}

function decodeXml(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

interface Property {
  readonly params: Record<string, string>;
  readonly value: string;
}

/** The VEVENTs of an iCalendar text. */
export function parseEvents(ics: string): CalendarEvent[] {
  const lines = ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const events: CalendarEvent[] = [];
  let current: Map<string, Property> | undefined;
  let depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = new Map();
      depth = 0;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("BEGIN:")) depth += 1;
    else if (line.startsWith("END:") && line !== "END:VEVENT") depth -= 1;
    else if (line === "END:VEVENT") {
      const event = toEvent(current);
      if (event) events.push(event);
      current = undefined;
    } else if (depth === 0) {
      const colon = line.indexOf(":");
      if (colon <= 0) continue;
      const [name = "", ...params] = line.slice(0, colon).split(";");
      if (current.has(name.toUpperCase())) continue;
      current.set(name.toUpperCase(), {
        params: Object.fromEntries(
          params.map((param) => {
            const [key = "", value = ""] = param.split("=");
            return [key.toUpperCase(), value.replace(/^"|"$/g, "")];
          }),
        ),
        value: line.slice(colon + 1),
      });
    }
  }
  return events;
}

function toEvent(properties: Map<string, Property>): CalendarEvent | undefined {
  const start = properties.get("DTSTART");
  if (!start) return undefined;
  const startDate = icsDate(start);
  if (!startDate) return undefined;
  const end = properties.get("DTEND");
  const endDate = (end && icsDate(end)) ?? startDate;
  const text = (name: string) => {
    const value = properties.get(name)?.value;
    return value === undefined ? undefined : unescapeText(value);
  };
  const location = text("LOCATION");
  const description = text("DESCRIPTION");
  return {
    uid: properties.get("UID")?.value ?? `${startDate.value}-${text("SUMMARY") ?? ""}`,
    summary: text("SUMMARY") ?? "",
    start: startDate.value,
    end: endDate.value,
    allDay: startDate.allDay,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
  };
}

function icsDate(property: Property): { value: string; allDay: boolean } | undefined {
  const raw = property.value.trim();
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (day || property.params.VALUE === "DATE") {
    return day ? { value: `${day[1]}-${day[2]}-${day[3]}`, allDay: true } : undefined;
  }
  const time = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(raw);
  if (!time) return undefined;
  const [, y, mo, d, h, mi, s, z] = time;
  // Without Z the time is local to TZID; the server's `expand` normally answers in UTC.
  return { value: `${y}-${mo}-${d}T${h}:${mi}:${s}${z ? "Z" : ""}`, allDay: false };
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, char: string) =>
    char === "n" || char === "N" ? "\n" : char,
  );
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Lines of at most 75 characters, continued by a space (RFC 5545). */
function fold(line: string): string {
  const parts = [line.slice(0, 75)];
  for (let index = 75; index < line.length; index += 74) parts.push(line.slice(index, index + 74));
  return parts.join("\r\n ");
}
