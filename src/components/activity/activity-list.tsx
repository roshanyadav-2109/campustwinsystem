"use client";
// Someone's activity as an event log, not a table (owner, 28 Dec 2026): a bar for each day, then day by day a line of events with
// the time to the second, a sign for the kind of event, what happened and its event name. A press opens the full record. The same
// thing done again and again in a row is one line with how often. IP and device only on sign-in rows (the database sends them for
// nothing else). "Show more" loads the next 100 older rows.
import { useState, useTransition } from "react";
import { None } from "@/components/student/record-list";
import { Icon, type IconName } from "@/ui/kit";
import { Btn, Filter } from "@/ui/parts";
import { ACTIVITY_PAGE, dayOf, deviceOf, eventName, fieldWords, timeOf, whatHappened, type ActivityRow } from "@/lib/activity-words";
import { moreActivity } from "@/app/dashboard/activity/actions";

type Sort = "sign" | "change" | "file" | "blocked";
type Tone = "add" | "edit" | "file" | "bad" | "plain";
const SORTS: { value: Sort; label: string }[] = [{ value: "sign", label: "Sign-ins" }, { value: "change", label: "Changes" }, { value: "file", label: "Files" }, { value: "blocked", label: "No access" }];
const sortOf = (r: ActivityRow): Sort => (r.kind.startsWith("sign_") ? "sign" : r.kind === "export" || r.kind === "download" ? "file" : r.kind === "refused" ? "blocked" : "change");
const isBad = (r: ActivityRow) => r.kind === "refused" || r.kind === "sign_in_failed";
// The thing it happened to, as a picture (owner, 28 Dec 2026): the first that fits the record's name.
const THINGS: [RegExp, IconName][] = [
  [/mark|result|grade|score/, "chart-bar"], [/test|exam|paper/, "exam"], [/homework|assignment|lesson|note/, "notebook"], [/library|book/, "books"],
  [/fee|payment|invoice|concession|refund|salary/, "receipt"], [/leave|attendance|holiday|calendar|timetable|schedule/, "calendar-dots"], [/bus|transport|route/, "bus"],
  [/certificate|degree|transcript/, "certificate"], [/login|account|password|identity|pass|visitor|gate/, "identification-card"], [/medic|health|clinic/, "first-aid"],
  [/club|group|parent|staff|member|team/, "users"], [/student|enrol|registration|admission/, "student"], [/hostel|room|campus|school|building/, "buildings"],
  [/message|notice|announce|talk|thread|reply|comment/, "chat-text"], [/photo|image|picture/, "image"], [/setting|config|role/, "gear"], [/subject|course|class|section/, "chalkboard"],
];
/** the thing, and what was done to it */
function look(r: ActivityRow): { thing: IconName; done: IconName; tone: Tone } {
  switch (r.kind) {
    case "sign_in": return { thing: "user", done: "check", tone: "add" };
    case "sign_out": return { thing: "user", done: "arrow-right", tone: "plain" };
    case "sign_in_failed": return { thing: "user", done: "x", tone: "bad" };
    case "refused": return { thing: "file-text", done: "lock", tone: "bad" };
  }
  const name = (r.entity ?? "").toLowerCase().replace(/_/g, " "), thing = THINGS.find(([t]) => t.test(name))?.[1] ?? "file-text";
  if (r.kind === "export" || r.kind === "download") return { thing, done: "arrow-down", tone: "file" };
  if (r.kind === "reveal") return { thing, done: "eye", tone: "edit" };
  return r.action === "added" ? { thing, done: "plus", tone: "add" } : r.action === "removed" ? { thing, done: "trash", tone: "bad" } : { thing, done: "pencil-simple", tone: "edit" };
}

type Line = { key: string; what: string; rows: ActivityRow[] };
type Day = { day: string; n: number; bad: number; lines: Line[] };
function daysOf(rows: ActivityRow[]): Day[] {
  const out: Day[] = [];
  for (const r of rows) {
    const day = dayOf(r.at), what = whatHappened(r);
    let d = out[out.length - 1];
    if (!d || d.day !== day) out.push(d = { day, n: 0, bad: 0, lines: [] });
    d.n++; if (isBad(r)) d.bad++;
    const last = d.lines[d.lines.length - 1];
    if (last && last.what === what && last.rows[0].kind === r.kind && last.rows[0].ip === r.ip && last.rows[0].device === r.device) last.rows.push(r);
    else d.lines.push({ key: `${r.kind}:${r.id}`, what, rows: [r] });
  }
  return out;
}

function Event({ line }: { line: Line }) {
  const r = line.rows[0], { thing, done, tone } = look(r), device = deviceOf(r), fields = fieldWords(r.fields, 20);
  const facts: [string, React.ReactNode][] = [
    ["Event", eventName(r)], ["Record", `#${r.id}`],
    [line.rows.length > 1 ? "Times" : "Time", `${dayOf(r.at)}, ${line.rows.map((x) => timeOf(x.at)).join(", ")} IST`],
    ...(fields ? [["Changed", fields]] as [string, string][] : []), ...(r.detail?.rows ? [["Rows", String(r.detail.rows)]] as [string, string][] : []),
    ...(device ? [["Device", device]] as [string, string][] : []), ...(r.ip ? [["IP address", r.ip]] as [string, string][] : []),
    ["Result", isBad(r) || !r.ok ? "Refused" : "Done"],
  ];
  return (
    <li className="log-event" data-tone={tone}>
      <details>
        <summary>
          <time dateTime={r.at}>{timeOf(r.at)}</time>
          <span className="log-node"><Icon name={thing} size={24} /><i><Icon name={done} size={11} weight={2.6} /></i></span>
          <span className="log-what"><b>{line.what}</b>{line.rows.length > 1 && <i>{line.rows.length} times</i>}{(device || r.ip) && <small>{device && <span>{device}</span>}{r.ip && <code>{r.ip}</code>}</small>}</span>
          <code className="log-name">{eventName(r)}</code>
          <Icon name="caret-down" size={14} className="log-caret" />
        </summary>
        <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </details>
    </li>
  );
}

export function ActivityList({ person, first, none }: { person: string | null; first: ActivityRow[]; none: string }) {
  const [rows, setRows] = useState(first);
  const [end, setEnd] = useState(first.length < ACTIVITY_PAGE);
  const [sort, setSort] = useState("");
  const [busy, start] = useTransition();
  const more = () => start(async () => {
    const last = rows[rows.length - 1];
    if (!last) return;
    const next = await moreActivity(person, last.at, last.id);
    // the same row may come twice when two have the same second; keep one
    setRows((r) => { const seen = new Set(r.map((x) => `${x.kind}:${x.id}`)); return [...r, ...next.filter((x) => !seen.has(`${x.kind}:${x.id}`))]; });
    if (next.length < ACTIVITY_PAGE) setEnd(true);
  });
  if (!rows.length) return <None>{none}</None>;
  const shown = sort ? rows.filter((r) => sortOf(r) === sort) : rows, days = daysOf(shown);
  const bars = days.slice(0, 31).reverse(), top = Math.max(1, ...bars.map((d) => d.n));
  const bad = shown.filter(isBad).length, there = SORTS.filter((s) => rows.some((r) => sortOf(r) === s.value));
  return (
    <div className="log">
      <div className="log-top">
        <p><b>{shown.length}</b> {shown.length === 1 ? "event" : "events"}{bad > 0 && <span><b>{bad}</b> refused</span>}</p>
        {there.length > 1 && <Filter label="Show" changed={!!sort} value={sort} onChange={setSort} options={[{ value: "", label: "Everything" }, ...there]} />}
      </div>
      {bars.length > 1 && (
        <ol className="log-bars" aria-label="Events on each day">{bars.map((d) => (
          <li key={d.day} title={`${d.day}: ${d.n} ${d.n === 1 ? "event" : "events"}${d.bad ? `, ${d.bad} refused` : ""}`}>
            <b>{d.n}</b>
            <span aria-hidden style={{ height: `${Math.max(6, (d.n / top) * 72)}px` }}>{d.bad > 0 && <i style={{ height: `${(d.bad / d.n) * 100}%` }} />}</span>
            <small>{d.day.replace(/ \d{4}$/, "")}</small>
          </li>
        ))}</ol>
      )}
      {days.map((d) => (
        <section key={d.day} className="log-day">
          <h2>{d.day}<span>{d.n} {d.n === 1 ? "event" : "events"}</span></h2>
          <ol>{d.lines.map((l) => <Event key={l.key} line={l} />)}</ol>
        </section>
      ))}
      {!end && <div className="more-row"><Btn onClick={more} disabled={busy}>{busy ? "Loading" : "Show older events"}</Btn></div>}
    </div>
  );
}
