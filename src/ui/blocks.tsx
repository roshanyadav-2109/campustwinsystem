// Things seen before they are read (owner, 31 Dec 2026: grey blocks as in Admissions, few words, our own small icons). Work that
// waits is a white block with its icon, its number and one or two words; a date is a calendar leaf. Looks: blocks.css.
// The full wording stays for screen readers and under the pointer. Server and client safe.
import Link from "@/components/ui/hover-link";
import { Icon, type IconName } from "./icon";
import "./blocks.css";

/** One waiting job, as every home already lists it. `word` replaces the number where there is none ("Not marked"). */
export type Work = { key: string; label: string; n: number | string | null | undefined; bad?: boolean; href?: string };

// what the job is, from its full words: its icon, and the one or two words that are enough beside the icon
const KIND: [RegExp, IconName, string?][] = [
  [/without attendance|sections? .*attendance today/i, "user-check", "Not marked"], [/below \d+% attendance/i, "warning-circle", "Low attendance"], [/attendance relaxation/i, "user-check", "Relaxations"], [/attendance correction/i, "user-check", "Corrections"],
  [/^marks to enter/i, "exam", "Marks to enter"], [/^(homework|assignments) to check/i, "notebook", "To check"], [/not shared with families/i, "chart-bar", "Marks to share"], [/internal marks/i, "exam", "Marks to sign"], [/answer scripts/i, "exam", "Scripts to mark"],
  [/student questions/i, "chat-text", "Questions"], [/staff leave/i, "calendar-minus", "Staff leave"], [/^leave to decide/i, "calendar-minus", "Leave"], [/at risk|who need help/i, "warning-circle", "Need help"],
  [/enquir/i, "phone", "Call back"], [/fee letters/i, "envelope-simple", "Fee letters"], [/concession/i, "receipt"], [/fee/i, "receipt", "Fees overdue"], [/requests? open/i, "chat-text", "Requests"], [/letters/i, "envelope-simple", "Letters"], [/transcript/i, "file-text", "Transcripts"],
  [/discipline/i, "warning-circle", "Discipline"], [/course choices/i, "books", "Course choices"], [/periods a week/i, "clock", "Too many periods"], [/visitor/i, "users", "Visitors"], [/id cards/i, "identification-card", "ID cards"], [/certificate/i, "certificate", "Certificates"], [/bus/i, "bus", "Buses"],
  [/attendance/i, "user-check"], [/marks|exam/i, "exam"],
];
export function WorkBlocks({ items }: { items: Work[] }) {
  return (
    <ul className="ct-work" data-n={Math.min(items.length, 4)}>{items.map((i) => {
      const [, icon, few] = KIND.find(([r]) => r.test(i.label)) ?? ([null, "list"] as const);
      const value = typeof i.n === "number" ? i.n.toLocaleString("en-IN") : i.n, words = typeof i.n === "string" && !/\d/.test(i.n);
      const inside = <><i><Icon name={icon} size={24} /></i><b data-words={words || undefined}>{value}</b><span>{few ?? i.label}</span>{i.href && <em aria-hidden><Icon name="caret-right" size={18} /></em>}</>;
      return <li key={i.key} data-bad={i.bad || undefined} title={i.label}>{i.href ? <Link prefetch={false} href={i.href} aria-label={`${i.label}, ${value}`}>{inside}</Link> : <div>{inside}</div>}</li>;
    })}</ul>
  );
}

const DATE_ICON: Record<string, IconName> = { holiday: "house", exam: "exam", ptm: "users", meeting: "users", activity: "users-three", sports: "users-three" };
/** Dates ahead: the day on a calendar leaf, its name, an icon for its kind. */
export function DateBlocks({ rows }: { rows: { title: string; type: string; from: string }[] }) {
  return (
    <ul className="ct-dates">{rows.map((e, i) => {
      const [, m, d] = e.from.split("-").map(Number), kind = e.type.replace(/_/g, " ");
      return (
        <li key={i}>
          <time dateTime={e.from}><small>{["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}</small><b>{d}</b></time>
          <span>{e.title}</span>
          <i title={kind[0].toUpperCase() + kind.slice(1)}><Icon name={DATE_ICON[e.type] ?? "calendar-dots"} size={20} /><span className="sr-only">{kind}</span></i>
        </li>
      );
    })}</ul>
  );
}
