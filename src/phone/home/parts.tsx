// The pieces every phone home is made of. A home is one short column: the pages used most, now, what waits, a few figures, the other pages, two notices.
import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { Icon, type GlyphName, type IconName } from "@/ui/icon";
import { btnClass } from "@/ui/parts";
import { readNotices } from "@/components/dashboards/student/home-data";
import { num, type Line } from "@/components/lead/parts";
import { NoticesList } from "@/components/dashboards/student/notices-list";
import { callName, greeting } from "@/components/dashboards/student/student-home";
import s from "@/components/dashboards/student/home.module.css";
import { words } from "./verbs";
import type { Due } from "../due";
import "./home.css";

const D = "/dashboard";

/** top: the four pages used most, in the soft blue ground at the top with the greeting and its buttons. */
export function Home({ name, actions, top, links, children }: { name: string | null; actions?: React.ReactNode; top?: React.ReactNode; links?: PageLink[]; children: React.ReactNode }) {
  return <div className={`${s.home} ph`}><div className="ph-sky"><h1>{greeting()}{name ? `, ${callName(name)}` : ""}</h1>{top ?? (links && <TopPages links={links} />)}{actions && <div className="ph-acts">{actions}</div>}</div>{children}</div>;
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
const Pic = ({ name, size }: { name: string; size: number }) => (
  // eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized
  <img src={`/art/home/${name}.webp`} alt="" width={size} height={size} />
);
// one line each under a round picture
const BRIEF: Record<string, string> = { "Exam timetable": "Exams", "Online tests": "Tests" };
/** The four pages used most, at the very top: a round picture and a name each. */
export function TopPages({ links }: { links: PageLink[] }) {
  if (links.length < 3) return null;
  return <nav className="ph-top" aria-label="Most used"><ul>{links.slice(0, 4).map(([name, pic, href]) => <li key={name}><Link prefetch={false} href={href}><i><Pic name={pic} size={38} /></i><span>{BRIEF[name] ?? name}</span></Link></li>)}</ul></nav>;
}
// what is left after the cards: a small coloured pill with a sign of its own
const PILL: Record<string, [GlyphName, string, string]> = {
  certificate: ["certificate", "#c2570c", "#fff3e8"], "pay-fees": ["receipt", "#12803c", "#e9f8ee"], "fee-receipt": ["file-text", "#4b3fc4", "#efedff"], "hall-ticket": ["identification-card", "#0e7480", "#e6f6f8"],
};
/** The other pages: light blue cards two beside each other, picture and name; more than four go on as pills. */
export function Tiles({ links }: { links: PageLink[] }) {
  const rest = links.length < 3 ? links : links.slice(4);
  if (!rest.length) return null;
  const cards = rest.slice(0, rest.length >= 4 ? 4 : rest.length - (rest.length % 2)), pills = rest.slice(cards.length);
  return (
    <nav className="ph-sec ph-more" aria-label="Quick links"><h2>Quick links</h2>
      {cards.length > 0 && <ul className="ph-cards">{cards.map(([name, pic, href]) => <li key={name}><Link prefetch={false} href={href}><Pic name={pic} size={40} /><span>{name}</span></Link></li>)}</ul>}
      {pills.length > 0 && <ul className="ph-pills">{pills.map(([name, pic, href]) => { const [glyph, ink, ground] = PILL[pic] ?? ["file-text", "#0f62fe", "#eaf2ff"]; return (
        <li key={name}><Link prefetch={false} href={href} style={{ background: ground }}><i style={{ background: ink }}><Icon name={glyph as GlyphName} size={15} /></i>{name}</Link></li>
      ); })}</ul>}
    </nav>
  );
}

/** The round sign at the head of a card that is not about one subject. */
export const Sign = ({ name, bad }: { name: IconName; bad?: boolean }) => <i aria-hidden className="ph-sign" data-bad={bad ? "" : undefined}><Icon name={name} size={20} /></i>;
export type Job = { key: string; lead: React.ReactNode; title: string; line?: string; /** when it must be done, or how much it is */ when?: Due; act: string; href: string };
/** What waits, one white card for each with its own button; they slide sideways. One alone takes the whole width. */
export function Jobs({ title, href, jobs }: { title: string; href?: string; jobs: Job[] }) {
  if (!jobs.length) return null;
  return (
    <Block title={title} href={href}>
      <ul className="ph-jobs" data-one={jobs.length === 1 ? "" : undefined}>{jobs.map((j) => (
        <li key={j.key}><Link prefetch={false} href={j.href}>
          <span className="ph-job-top">{j.lead}<span><b>{j.title}</b>{j.line && <small>{j.line}</small>}</span></span>
          <span className="ph-job-end">{j.when && <em data-tone={j.when.tone}>{j.when.text}</em>}<RowBtn>{j.act}</RowBtn></span>
        </Link></li>
      ))}</ul>
    </Block>
  );
}

export type Figure = { title: string; value: string; /** how it moved */ change?: { by: string; up: boolean }; bad?: boolean; href: string };
/** Two figures beside each other; each opens its own page, where the graph is. */
export function Numbers({ items }: { items: (Figure | null | false | undefined)[] }) {
  const shown = items.filter((i): i is Figure => !!i);
  if (!shown.length) return null;
  return (
    <ul className="ph-nums">{shown.map((i) => (
      <li key={i.title}><Link prefetch={false} href={i.href}><span>{i.title}</span><b data-bad={i.bad ? "" : undefined}>{i.value}</b>
        {i.change && <em data-up={i.change.up ? "" : undefined}><Icon name={i.change.up ? "arrow-up" : "arrow-down"} size={12} /><span className="sr-only">{i.change.up ? "Up" : "Down"} </span>{i.change.by}</em>}</Link></li>
    ))}</ul>
  );
}

export async function News() {
  const items = await readNotices().catch(() => null);
  if (!items?.length) return null;
  const top = [...items].sort((a, b) => Number(b.urgent) - Number(a.urgent) || Number(b.unread) - Number(a.unread)).slice(0, 2);
  return <Block title="Notices" href={`${D}/announcements`}><NoticesList items={top} alerts={[]} href={`${D}/announcements`} /></Block>;
}
