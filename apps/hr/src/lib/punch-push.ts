// Reading punches that attendance machines push to us. Plain functions (erasable TypeScript only, so Node can run
// this file directly in the test). Every parser returns rows { u: user code on the machine, t: time as written }.
// Times are either "YYYY-MM-DD HH:MM:SS" (the machine clock: the database reads it in the machine's time zone)
// or ISO with an offset ("2026-11-30T09:01:02+05:30").
//
// Sources
//  ZKTeco / eSSL / Identix / most "ADMS" machines: ZKTeco "Attendance PUSH Communication Protocol" (PUSH SDK, v3.x PDF; copies at
//    https://cdn.tvc.mx/media/92189/General-Introduction-of-PUSH-SDK-Protocol.pdf and
//    https://studylib.net/doc/27718586/ilide.info-attendance-push-communication-protocol-2020032...) and the open implementations
//    https://github.com/xeechaun/ZKTecoPushSDK and https://packagist.org/packages/dewanlab/laravel-zkteco-adms-core :
//    GET /iclock/cdata?SN=..&options=all (handshake), POST /iclock/cdata?SN=..&table=ATTLOG&Stamp=.. (body: one line per punch,
//    tab separated: PIN, "YYYY-MM-DD HH:MM:SS", status, verify, workcode...), GET /iclock/getrequest?SN=.. (heartbeat / commands),
//    POST /iclock/devicecmd?SN=.. (command results). Answer "OK" (POST ATTLOG answers "OK:<rows>").
//  Hikvision access control: ISAPI "HTTP listening / event notification" (Intelligent Security API, Person-Based Access Control
//    guide; https://tpp.hikvision.com/tpp/OpenCapabilities, PUT /ISAPI/Event/notification/httpHosts): the terminal POSTs JSON or
//    multipart/form-data with an "event_log" JSON part: eventType AccessControllerEvent, dateTime, AccessControllerEvent.employeeNoString.
//  Suprema BioStar 2: no push; events come from /api/events/search (https://docs.supremainc.com/api/bsxapi) or the WebSocket
//    (https://support.supremainc.com/en/support/solutions/articles/24000022040). We accept the events/search JSON shape if a relay posts it.
//  Matrix COSEC, Realtime, Mantra and others: no public push spec found; a generic JSON / form shape is accepted (best effort).

export type Row = { u: string; t: string; d?: "in" | "out" };
export const MAX_BODY = 262144;
export const MAX_ROWS = 1000;

const p2 = (n: number) => String(n).padStart(2, "0");

function validParts(y: number, mo: number, d: number, h: number, mi: number, s: number): boolean {
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59 || y < 2000 || y > 2100) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

// One time as the database wants it, or null. Accepts ISO (with or without offset), "YYYY-MM-DD HH:MM[:SS]",
// "DD/MM/YYYY HH:MM[:SS]", "DD-MM-YYYY ...", and COSEC-style "DDMMYYYY" + "HHMMSS" given as two parts joined by a space.
export function normaliseStamp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) {
    const [y, mo, d, h, mi, se] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
    if (!validParts(y, mo, d, h, mi, se)) return null;
    const off = m[7] ? (m[7] === "Z" ? "Z" : m[7].length === 5 ? m[7].slice(0, 3) + ":" + m[7].slice(3) : m[7]) : "";
    return `${m[1]}-${m[2]}-${m[3]}${off ? "T" : " "}${p2(h)}:${p2(mi)}:${p2(se)}${off}`;
  }
  m = s.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const [d, mo, y, h, mi, se] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
    if (!validParts(y, mo, d, h, mi, se)) return null;
    return `${y}-${p2(mo)}-${p2(d)} ${p2(h)}:${p2(mi)}:${p2(se)}`;
  }
  m = s.match(/^(\d{2})(\d{2})(\d{4})[ T](\d{2}):?(\d{2}):?(\d{2})?$/);
  if (m) {
    const [d, mo, y, h, mi, se] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
    if (!validParts(y, mo, d, h, mi, se)) return null;
    return `${y}-${p2(mo)}-${p2(d)} ${p2(h)}:${p2(mi)}:${p2(se)}`;
  }
  return null;
}

// Which way a punch went, from what the machine sends: ADMS status (0 check-in, 1 check-out, 2 break-out, 3 break-in,
// 4 overtime-in, 5 overtime-out), Hikvision attendanceStatus (checkIn, checkOut, breakIn, breakOut), or a generic word.
export function direction(v: unknown): "in" | "out" | undefined {
  const s = (typeof v === "number" ? String(v) : typeof v === "string" ? v : "").trim().toLowerCase().replace(/[\s_-]/g, "");
  if (["0", "3", "4", "in", "checkin", "breakin", "overtimein", "entry", "enter"].includes(s)) return "in";
  if (["1", "2", "5", "out", "checkout", "breakout", "overtimeout", "exit", "leave"].includes(s)) return "out";
  return undefined;
}

function push(out: Row[], u: unknown, t: unknown, d?: unknown) {
  const code = (typeof u === "number" ? String(u) : typeof u === "string" ? u : "").trim();
  const at = normaliseStamp(t);
  if (!code || code.length > 40 || !at || out.length >= MAX_ROWS) return;
  const dir = direction(d);
  out.push(dir ? { u: code, t: at, d: dir } : { u: code, t: at });
}

// ZKTeco ADMS: ATTLOG body.
export function parseAdms(body: string): Row[] {
  const out: Row[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const f = line.split("\t");
    if (f.length >= 2) push(out, f[0], f[1], f[2]);
    else {
      const w = line.trim().split(/\s+/); // some firmwares separate by spaces: PIN date time status ...
      if (w.length >= 3) push(out, w[0], w[1] + " " + w[2], w[3]);
    }
  }
  return out;
}

// The first complete JSON object in a text (multipart bodies carry it among other parts).
export function firstJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// Hikvision access control event: only events that name a person count as a punch.
export function parseHikvision(text: string): Row[] {
  const out: Row[] = [];
  const j = firstJson(text);
  const list = Array.isArray(j) ? j : [j];
  for (const ev of list) {
    if (!isObj(ev)) continue;
    const ace = isObj(ev.AccessControllerEvent) ? ev.AccessControllerEvent : null;
    if (!ace) continue;
    const who = ace.employeeNoString ?? ace.employeeNo;
    push(out, who, ev.dateTime, ace.attendanceStatus);
  }
  return out;
}

const USER_KEYS = ["user", "userid", "user_id", "userId", "uid", "pin", "empcode", "emp_code", "employee", "employee_code", "code", "id"];
const DIR_KEYS = ["direction", "inout", "in_out", "io", "punch_type", "punchType", "attendanceStatus"];
const TIME_KEYS = ["time", "timestamp", "datetime", "dateTime", "punch_time", "punchTime", "at", "date_time", "eventtime", "event_time"];

function pickUser(o: Obj): unknown {
  for (const k of USER_KEYS) {
    const v = o[k];
    if (typeof v === "string" || typeof v === "number") return v;
    if (isObj(v)) { const inner = pickUser(v); if (inner !== undefined) return inner; } // BioStar: user_id: { user_id: "1" }
  }
  return undefined;
}
function pickDir(o: Obj): unknown {
  for (const k of DIR_KEYS) if (typeof o[k] === "string" || typeof o[k] === "number") return o[k];
  return undefined;
}
function pickTime(o: Obj): unknown {
  const d = o.date ?? o.Date, t = o.time ?? o.Time;
  if (typeof d === "string" && typeof t === "string") return d + " " + t;      // COSEC style: date + time apart
  if (typeof d === "number" && typeof t === "number") return String(d).padStart(8, "0") + " " + String(t).padStart(6, "0");
  for (const k of TIME_KEYS) if (typeof o[k] === "string") return o[k];
  return undefined;
}

// Generic JSON: an array, or { punches | logs | events | data | rows | EventCollection.rows : [...] }, or one object.
export function parseGeneric(j: unknown): Row[] {
  const out: Row[] = [];
  let list: unknown[] = [];
  if (Array.isArray(j)) list = j;
  else if (isObj(j)) {
    const ec = isObj(j.EventCollection) ? j.EventCollection.rows : undefined;
    const arr = [j.punches, j.logs, j.events, j.data, j.rows, ec].find((x) => Array.isArray(x));
    list = Array.isArray(arr) ? arr : [j];
  }
  for (const it of list) if (isObj(it)) push(out, pickUser(it), pickTime(it), pickDir(it));
  return out;
}

// Form or query style (COSEC and others): userid=..&date=..&time=..
export function parseForm(params: URLSearchParams): Row[] {
  const o: Obj = {};
  params.forEach((v, k) => { o[k] = v; });
  const out: Row[] = [];
  push(out, pickUser(o), pickTime(o), pickDir(o));
  return out;
}

export function parseVendor(vendor: string, body: string, contentType: string): Row[] {
  switch (vendor) {
    case "hikvision": return parseHikvision(body);
    case "cosec":
    case "realtime":
    case "mantra":
    case "biostar":
    case "generic":
    case "other": {
      if (contentType.includes("application/x-www-form-urlencoded")) return parseForm(new URLSearchParams(body));
      let j: unknown = null;
      try { j = JSON.parse(body); } catch { j = firstJson(body); }
      return parseGeneric(j);
    }
    default: return [];
  }
}

// The text a ZKTeco machine gets after its first call: send punches as they happen, no operation log or photos.
export function admsOptions(sn: string): string {
  return [
    `GET OPTION FROM: ${sn.replace(/[^A-Za-z0-9_-]/g, "")}`,
    "ATTLOGStamp=None", "OPERLOGStamp=9999", "ATTPHOTOStamp=None",
    "ErrorDelay=60", "Delay=30", "TransTimes=00:00;14:05", "TransInterval=1",
    "TransFlag=TransData AttLog", "Realtime=1", "Encrypt=None", "",
  ].join("\n");
}
