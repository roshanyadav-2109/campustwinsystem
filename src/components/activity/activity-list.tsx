"use client";
// Someone's activity, newest first, the day written once for its rows. IP and device only on sign-in rows (the database
// sends them for nothing else). "Show more" loads the next 100 older rows.
import { useState, useTransition } from "react";
import { Records } from "@/components/student/record-list";
import { Icon, type IconName } from "@/ui/kit";
import { Btn } from "@/ui/parts";
import { ACTIVITY_PAGE, dayOf, deviceOf, timeOf, whatHappened, type ActivityRow } from "@/lib/activity-words";
import { moreActivity } from "@/app/dashboard/activity/actions";

type Tone = "add" | "edit" | "file" | "bad" | "plain";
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

/** the picture before the words: no block behind it, a small badge for what was done */
function Pic({ r }: { r: ActivityRow }) {
  const { thing, done, tone } = look(r);
  return <span className="act-pic" data-tone={tone}><Icon name={thing} size={26} /><i><Icon name={done} size={10} weight={2.6} /></i></span>;
}

export function ActivityList({ person, first, none }: { person: string | null; first: ActivityRow[]; none: string }) {
  const [rows, setRows] = useState(first);
  const [end, setEnd] = useState(first.length < ACTIVITY_PAGE);
  const [busy, start] = useTransition();
  const more = () => start(async () => {
    const last = rows[rows.length - 1];
    if (!last) return;
    const next = await moreActivity(person, last.at, last.id);
    // the same row may come twice when two have the same second; keep one
    setRows((r) => { const seen = new Set(r.map((x) => `${x.kind}:${x.id}`)); return [...r, ...next.filter((x) => !seen.has(`${x.kind}:${x.id}`))]; });
    if (next.length < ACTIVITY_PAGE) setEnd(true);
  });
  return (
    <>
      <Records label="Activity" none={none} size={100000}
        columns={[{ label: "Day", width: "13%" }, { label: "Time", width: "9%" }, { label: "What happened" }, { label: "Device", width: "22%" }, { label: "IP address", width: "14%" }]}
        rows={rows.map((r) => {
          const what = whatHappened(r), day = dayOf(r.at);
          return { id: `${r.kind}:${r.id}`, name: what, group: day, cells: [day, timeOf(r.at), <span key="w" className="act-what"><Pic r={r} />{what}</span>, deviceOf(r), r.ip ?? ""] };
        })} />
      {!end && rows.length > 0 && (
        <div className="more-row">
          <span className="text-[13px] tabular-nums text-ink-900">{rows.length} shown</span>
          <Btn size={28} onClick={more} disabled={busy}>{busy ? "Loading" : "Show more"}</Btn>
        </div>
      )}
    </>
  );
}
