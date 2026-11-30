// iCalendar (RFC 5545) writer for the calendar subscription links. Pure functions, no server imports, so tests can run them.
// RFC 5545: https://www.rfc-editor.org/rfc/rfc5545  (3.1 lines end CRLF and are folded at 75 octets; 3.3.11 TEXT escaping;
// 3.6.5 VTIMEZONE). Refresh hints: RFC 7986 https://www.rfc-editor.org/rfc/rfc7986 (REFRESH-INTERVAL, COLOR), and the
// widely used X-WR-CALNAME / X-PUBLISHED-TTL that Google Calendar and Outlook read.

export type FeedEvent = {
  uid: string;
  stamp?: string | null;      // ISO timestamp for DTSTAMP and LAST-MODIFIED; stable so clients do not see a change every fetch
  allday: boolean;
  start: string;              // allday: YYYY-MM-DD; timed: YYYY-MM-DDTHH:MM:SS (India time)
  end: string;                // allday: the day AFTER the last day (exclusive); timed: end time
  summary: string;
  desc?: string | null;
};

// TEXT values: backslash, semicolon, comma and newlines are escaped (3.3.11). Control characters are dropped.
export function escapeText(s: string): string {
  return String(s ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

// Folds a content line at 75 OCTETS (not characters), never inside a UTF-8 sequence; continuation lines start with one space.
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {            // iterates by code point
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { out.push(cur); cur = ""; bytes = 0; limit = 74; }   // the leading space counts as one octet
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const compactDate = (d: string) => d.replace(/-/g, "");
const compactTime = (t: string) => t.replace(/[-:]/g, "");
const stampOf = (iso: string | null | undefined, fallback: string) => {
  const t = iso ? Date.parse(iso) : NaN;
  const d = Number.isNaN(t) ? new Date(fallback) : new Date(t);
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
};

// India has had no daylight saving since 1945, so a single STANDARD component (+05:30) describes Asia/Kolkata for ever.
export const VTIMEZONE_KOLKATA = [
  "BEGIN:VTIMEZONE",
  "TZID:Asia/Kolkata",
  "BEGIN:STANDARD",
  "DTSTART:19450101T000000",
  "TZOFFSETFROM:+0530",
  "TZOFFSETTO:+0530",
  "TZNAME:IST",
  "END:STANDARD",
  "END:VTIMEZONE",
];

export function buildIcs(name: string, events: FeedEvent[], nowIso: string): string {
  const L: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Eternity HR//Calendar feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    `NAME:${escapeText(name)}`,
    "X-WR-TIMEZONE:Asia/Kolkata",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];
  if (events.some((e) => !e.allday)) L.push(...VTIMEZONE_KOLKATA);
  for (const e of events) {
    L.push("BEGIN:VEVENT", `UID:${escapeText(e.uid)}`, `DTSTAMP:${stampOf(e.stamp, nowIso)}`);
    if (e.allday) L.push(`DTSTART;VALUE=DATE:${compactDate(e.start)}`, `DTEND;VALUE=DATE:${compactDate(e.end)}`, "TRANSP:TRANSPARENT");
    else L.push(`DTSTART;TZID=Asia/Kolkata:${compactTime(e.start)}`, `DTEND;TZID=Asia/Kolkata:${compactTime(e.end)}`, "TRANSP:TRANSPARENT");
    L.push(`SUMMARY:${escapeText(e.summary)}`);
    if (e.desc) L.push(`DESCRIPTION:${escapeText(e.desc)}`);
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(foldLine).join("\r\n") + "\r\n";
}
