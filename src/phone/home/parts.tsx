// The pieces every phone home is made of. A home is one short column: now, what waits, the pages used most, a few figures, two notices.
import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/ui/icon";
import { btnClass } from "@/ui/parts";
import { readNotices } from "@/components/dashboards/student/home-data";
import { num, type Line } from "@/components/lead/parts";
import { NoticesList } from "@/components/dashboards/student/notices-list";
import { callName, greeting } from "@/components/dashboards/student/student-home";
import s from "@/components/dashboards/student/home.module.css";
import { words } from "./verbs";
import "./home.css";

const D = "/dashboard";

export function Home({ name, actions, children }: { name: string | null; actions?: React.ReactNode; children: React.ReactNode }) {
  return <div className={`${s.home} ph`}><h1>{greeting()}{name ? `, ${callName(name)}` : ""}</h1>{actions && <div className="ph-acts">{actions}</div>}{children}</div>;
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

/** The pages used most: one white block, a picture and a name each, always whole rows (3, 4, 6 or 8). */
export function Tiles({ links }: { links: [string, string, string][] }) {
  const n = links.length, shown = links.slice(0, n >= 8 ? 8 : n === 7 ? 6 : n === 5 ? 4 : n);
  if (!shown.length) return null;
  return (
    <nav className="ph-sec ph-tiles" aria-label="Quick links"><h2>Quick links</h2>
      <ul data-three={shown.length % 3 === 0 ? "" : undefined}>{shown.map(([label, art, href]) => (
        <li key={label}><Link prefetch={false} href={href}>
          {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized */}
          <i><img src={`/art/home/${art}.webp`} alt="" width={40} height={40} /></i><span>{label}</span>
        </Link></li>
      ))}</ul>
    </nav>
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
