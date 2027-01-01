// The pieces every phone home is made of. A home is one short column: the pages used most, now, what waits, a few figures, two notices.
import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/ui/icon";
import { btnClass } from "@/ui/parts";
import { readNotices } from "@/components/dashboards/student/home-data";
import { num, type Line } from "@/components/lead/parts";
import { NoticesList } from "@/components/dashboards/student/notices-list";
import { callName, greeting } from "@/components/dashboards/student/student-home";
import s from "@/components/dashboards/student/home.module.css";
import { getSession } from "@/lib/session";
import { GoLiveHome } from "@/components/settings/golive-home";
import { words } from "./verbs";
import { Sign, Waiting } from "./waiting";
import { picFor, sayFor } from "./needs";
import "./home.css";

const D = "/dashboard";

/** hero: the one figure on the blue ground at the top. top: the pages used most, the first thing on the white sheet. */
export function Home({ name, hero, actions, top, links, children }: { name: string | null; hero?: React.ReactNode; actions?: React.ReactNode; top?: React.ReactNode; links?: PageLink[]; children: React.ReactNode }) {
  return <div className={`${s.home} ph`}><div className="ph-sky"><h1>{greeting()}{name ? `, ${callName(name)}` : ""}</h1>{hero && <Suspense fallback={<div className="ph-hero" />}>{hero}</Suspense>}</div>
    <div className="ph-sheet">{top ?? (links && <TopPages links={links} />)}{actions && <div className="ph-acts">{actions}</div>}<Suspense fallback={null}><Setup /></Suspense>{children}</div></div>;
}
/** A new institution: what is still to be set up, for those who set it up. */
async function Setup() {
  const session = await getSession();
  return session && <GoLiveHome session={session} />;
}
/** One part of the home, which arrives by itself; h keeps its place until then. */
export const Part = ({ h, children }: { h?: number; children: React.ReactNode }) => <Suspense fallback={<div className="ph-wait" style={{ height: h ?? 0 }} />}>{children}</Suspense>;

export function Block({ title, href, more, children }: { title: string; href?: string; more?: string; children: React.ReactNode }) {
  return <section className="ph-sec"><header><h2>{title}</h2>{href && <Link prefetch={false} href={href}>{more ?? "See all"}</Link>}</header>{children}</section>;
}

export type Row = { key: string; label: string; value?: React.ReactNode; bad?: boolean; href: string };
/** The black button of a row, drawn on the row itself: the whole row is what one presses. */
export const RowBtn = ({ children }: { children: React.ReactNode }) => <span className={btnClass(28, "secondary", "ph-btn")}>{children}</span>;
/** The lines a wide home shows, as rows: zero is not a row. */
export const lineRows = (lines: Line[]): Row[] => lines.filter((l) => l.n != null && l.n !== 0 && l.n !== "").map((l) => ({ key: l.key, label: l.label, value: typeof l.n === "number" ? num(l.n) : l.n, bad: l.bad, href: l.href ?? D }));
/** What waits for this person, a card each. */
export function Needs({ rows }: { rows: Row[] }) {
  return <Waiting title="Needs you" jobs={rows.map((r) => {
    const w = words(r.key, r.value), [title, line] = sayFor(r.key, r.label), state = w.line ?? (r.value === "Not marked" ? "Not marked today" : null);
    return { key: r.key + r.label, lead: <Sign pic={picFor(r.key, r.href)} />, title, line, when: state ? { text: state, tone: r.bad ? "bad" as const : undefined } : null, act: w.act, href: r.href };
  })} />;
}
/** What waits for this person; nothing at all when nothing does. */
export function Rows({ title, rows }: { title: string; rows: Row[] }) {
  if (!rows.length) return null;
  return (
    <Block title={title}>
      <ul className="ph-rows">{rows.map((r) => {
        const w = words(r.key, r.value), inside = <><span><b>{r.label}</b>{w.line && <small data-bad={r.bad ? "" : undefined}>{w.line}</small>}</span><RowBtn>{w.act}</RowBtn></>;
        // a list further down this page: a plain link, so the browser opens the fold that holds it
        return <li key={r.key}>{r.href.startsWith("#") ? <a href={r.href}>{inside}</a> : <Link prefetch={false} href={r.href}>{inside}</Link>}</li>;
      })}</ul>
    </Block>
  );
}

export type PageLink = [name: string, picture: string, href: string];
// one line each under a tile
const BRIEF: Record<string, string> = { "Exam timetable": "Exams", "Online tests": "Tests", "My progress": "Progress" };
/** The pages used most, at the head of the sheet: our own coloured drawing on a soft light square, as PolicyBazaar has them (owner, 1 Jan 2027: no line icons here), and a name. More than three slide sideways, the fourth half seen, so one knows there are more. */
export function TopPages({ links }: { links: PageLink[] }) {
  if (!links.length) return null;
  return (
    <nav className="ph-top" aria-label="Quick links"><ul data-more={links.length > 3 ? "" : undefined}>{links.map(([name, pic, href]) => (
      <li key={name}><Link prefetch={false} href={href}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized */}
        <i><img src={`/art/home/${pic}.webp`} alt="" width={46} height={46} /></i><span>{BRIEF[name] ?? name}</span>
      </Link></li>
    ))}</ul></nav>
  );
}

export type Figure = { title: string; value: string; /** how it moved */ change?: { by: string; up: boolean }; bad?: boolean; href: string; min?: number; short?: number };
/** Two figures beside each other; each opens its own page, where the graph is. */
export function Numbers({ items }: { items: (Figure | null | false | undefined)[] }) {
  const shown = items.filter((i): i is Figure => !!i);
  if (!shown.length) return null;
  return (
    <ul className="ph-nums">{shown.map((i) => (
      <li key={i.title}><Link prefetch={false} href={i.href}><span>{i.title}</span><b data-bad={i.bad ? "" : undefined}>{i.value}</b>
        {i.change && <em data-up={i.change.up ? "" : undefined}><Icon name={i.change.up ? "solid-arrow-up" : "solid-arrow-down"} size={14} /><span className="sr-only">{i.change.up ? "Up" : "Down"} </span>{i.change.by}</em>}</Link></li>
    ))}</ul>
  );
}

export async function News() {
  const items = await readNotices().catch(() => null);
  if (!items?.length) return null;
  const top = [...items].sort((a, b) => Number(b.urgent) - Number(a.urgent) || Number(b.unread) - Number(a.unread)).slice(0, 2);
  return <Block title="Notices" href={`${D}/announcements`}><NoticesList items={top} alerts={[]} href={`${D}/announcements`} /></Block>;
}
