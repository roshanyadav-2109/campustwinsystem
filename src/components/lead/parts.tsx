// The home of the people who lead the academic side (principal, dean, head of department, management): the pieces every one of
// them shares. A home answers, in this order: what waits for my decision, what is going wrong, how we are doing.
// Same grid and lists as the student's and the teacher's home (home.module.css); below 760px everything stands in one column.
import { EmptyState, type ArtName } from "@/components/ui/empty";
import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { getDashT } from "@/i18n/server";
import type { Session } from "@/lib/session";
import { getTodo } from "@/lib/data/todo";
import { minutesIST, readEvents, readNotices, shortDate, todayIST } from "@/components/dashboards/student/home-data";
import { NoticesList } from "@/components/dashboards/student/notices-list";
import { Card, isOfficial } from "@/ui/parts";
import { Icon } from "@/ui/kit";
import s from "@/components/dashboards/student/home.module.css";
export { Figures, type FigureBlock } from "./figures";

const D = "/dashboard";
export const num = (n: number | null | undefined) => Number(n ?? 0).toLocaleString("en-IN");
export const rupees = (n: number | null | undefined) => `₹${Math.round(Number(n ?? 0)).toLocaleString("en-IN")}`;
/** One decimal, only where there is one: 82%, 82.4%. Nothing at all while there is no figure. */
export const pct = (n: number | null | undefined) => (n == null ? null : `${Math.round(Number(n) * 10) / 10}%`);

const greeting = () => { const m = minutesIST(); return m < 720 ? "Good morning" : m < 1020 ? "Good afternoon" : "Good evening"; };
// "Dr. Meera Joshi" stays whole; "Meera Joshi" is called Meera
const callName = (full: string) => { const first = full.trim().split(/\s+/)[0] ?? ""; return first.replace(/\./g, "").length > 2 ? first : full.trim(); };

/** The frame: a greeting, its buttons (the red one last), and the blocks. */
export function LeadHome({ name, actions, children }: { name: string | null; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={s.home}>
      <header className={s.head}><h1>{greeting()}{name && !isOfficial(name) ? `, ${callName(name)}` : ""}</h1>{actions}</header>
      {children}
    </div>
  );
}

/** The same grid and tiles on a page that is not a home: the page keeps its own PageHead. */
export const Body = ({ children }: { children: React.ReactNode }) => <div className={s.home}>{children}</div>;
export const Row = ({ children }: { children: React.ReactNode }) => <div className={`${s.grid} mb-4`}>{children}</div>;
/** One grey section. size: 7 or 5 of the 12 columns, else the whole width. */
export function Tile({ title, href, size = "", right, children }: { title: string; href?: string; size?: "c7" | "c5" | ""; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card title={title} href={href} right={right} className={`${s.tile} ${size ? s[size] : ""}`}>
      <Suspense fallback={<div className="h-24"><span className="sr-only">Loading</span></div>}>{children}</Suspense>
    </Card>
  );
}
export const Plain = ({ children, art = "nothing-yet" }: { children: React.ReactNode; art?: ArtName }) => <EmptyState size={150} art={art} title={children} />;

/** One line of work or one problem: words, a figure, and the page that holds the list. Zero is not a line. */
export type Line = { key: string; label: string; n: number | string | null | undefined; bad?: boolean; href?: string };
export function Lines({ items, none }: { items: Line[]; none: string }) {
  const shown = items.filter((i) => i.n != null && i.n !== 0 && i.n !== "");
  if (!shown.length) return <Plain>{none}</Plain>;
  return (
    <ul className={s.list}>
      {shown.map((i) => {
        const inside = <><span title={i.label}>{i.label}</span><em className={`text-[16px] font-bold not-italic tabular-nums ${i.bad ? "text-[var(--k-alert)]" : ""}`}>{typeof i.n === "number" ? num(i.n) : i.n}</em></>;
        return <li key={i.key}>{i.href
          ? <Link prefetch={false} href={i.href} className={`${s.row} ${s.near}`}>{inside}<span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span></Link>
          : <div className="flex min-h-[52px] items-center gap-3.5 px-3 py-1.5">{inside}</div>}</li>;
      })}
    </ul>
  );
}

const WORK: Record<string, string> = {
  attendance: "Sections without attendance today", marks: "Marks not shared with families", enquiries: "Enquiries to call back", overdue: "Fee bills past their due date",
  letters: "Fee letters asked for", staffLeave: "Staff leave to decide", desk: "Requests open",
};
export const waitingLines = async (session: Session): Promise<Line[]> => (await getTodo(session)).map((i) => ({ key: i.key, label: WORK[i.key] ?? i.key, n: i.count, href: i.href }));
/** What waits today for the head or the office; `more` joins what the home knows itself. */
export async function Waiting({ session, more = [] }: { session: Session; more?: Line[] }) {
  return <Lines none="All caught up" items={[...more, ...await waitingLines(session)]} />;
}

export const Wait = ({ h = 166 }: { h?: number }) => <div className="mb-4 rounded-[8px] bg-panel" style={{ height: h }}><span className="sr-only">Loading</span></div>;

/** A section that stands on the white page: a heading, a side job, a table. */
export function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return <section className="mb-9"><div className="mb-3 flex min-h-9 flex-wrap items-center gap-2"><h2 className="ct-h2 mr-auto">{title}</h2>{right}</div>{children}</section>;
}

// ---------------------------------------------------------------- notices and dates, the last row of every home
export async function News() {
  const { t } = await getDashT();
  return (
    <Row>
      <Tile title={t("announce.title")} href={`${D}/announcements`} size="c7"><Notices /></Tile>
      <Tile title="Coming up" href={`${D}/calendar`} size="c5"><Events /></Tile>
    </Row>
  );
}
async function Notices() {
  const items = await readNotices();
  return items.length ? <NoticesList items={items} alerts={[]} href={`${D}/announcements`} /> : <Plain art="no-notices">No notices yet</Plain>;
}
async function Events() {
  const today = todayIST(), rows = (await readEvents())?.filter((e) => e.to >= today).slice(0, 4);
  if (!rows) return <Plain>This could not be loaded. Reload the page to try again.</Plain>;
  if (!rows.length) return <Plain>Nothing coming up</Plain>;
  return (
    <ul>{rows.map((e, i) => (
      <li key={i} className="flex min-h-[48px] items-center gap-4"><time dateTime={e.from} className="w-16 flex-none font-semibold tabular-nums">{shortDate(e.from)}</time><span className="min-w-0 flex-1">{e.title}</span><span className="capitalize">{e.type.replace(/_/g, " ")}</span></li>
    ))}</ul>
  );
}
