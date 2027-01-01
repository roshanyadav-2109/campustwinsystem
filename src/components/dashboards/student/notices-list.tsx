"use client";
/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized, compressed images */
import { Attachments, TitleWithClip, attachmentsOf } from "@/components/announcements/attachments";
import { useRef, useState } from "react";
import Link from "@/components/ui/hover-link";
import { Btn, Face } from "@/ui/parts";
import { Icon } from "./icon";
import { markNoticeRead } from "@/app/dashboard/announcements/notice-actions";
import type { HomeNotice } from "./home-data";
import { UrgentMark } from "./signs";
import s from "./home.module.css";
import { StaffFace, StaffName } from "@/ui/student-name";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MON[m - 1]} ${y}`; };

// Urgent notices and courses short of attendance first, then the ones not read yet, then the latest. A notice opens at the side of
// the page, and has then been read (as on the notice board).
export function NoticesList({ items, alerts, href }: { items: HomeNotice[]; alerts: { text: string; href: string }[]; href: string }) {
  const [sel, setSel] = useState<HomeNotice | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  const [seen, setSeen] = useState<number[]>([]);
  const fresh = (n: HomeNotice) => n.unread && !seen.includes(n.id);
  const open = (n: HomeNotice) => { setSel(n); box.current?.showModal(); if (fresh(n)) { setSeen((l) => [...l, n.id]); void markNoticeRead(n.id); } };
  const urgent = items.filter((n) => n.urgent), rest = items.filter((n) => !n.urgent).sort((a, b) => Number(b.unread) - Number(a.unread)); // the order stays while one is read
  const go = <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>;
  const line = (n: HomeNotice) => (
    <li key={n.id}>
      <button type="button" className={s.msg} data-read={fresh(n) ? "no" : "yes"} onClick={() => open(n)} aria-haspopup="dialog">
        {n.urgent ? <UrgentMark label="Urgent" /> : n.by ? <span aria-hidden>{n.by.id ? <StaffFace id={n.by.id} name={n.by.name} size={32} still /> : <Face name={n.by.name} gender={n.by.gender} size={32} />}</span> : <span className={s.orb} aria-hidden />}
        <span className={n.urgent || fresh(n) ? s.hot : undefined} title={n.title}><TitleWithClip title={n.title} n={attachmentsOf(n).length} />{fresh(n) && <span className="sr-only">, not read yet</span>}</span>{go}
      </button>
    </li>
  );
  return (
    <>
      <ul className={s.msgs}>
        {[...urgent.map(line),
          ...alerts.map((a) => (
            <li key={a.text}><Link prefetch={false} href={a.href} className={s.msg}><UrgentMark label="Needs attention" /><span className={s.hot} title={a.text}>{a.text}</span>{go}</Link></li>
          )), ...rest.map(line)].slice(0, 4)}
      </ul>
      <dialog ref={box} className={s.panel} aria-labelledby="home-notice" onClose={() => setSel(null)} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        {sel && (
          <div className={s.sheet}>
            <header>
              <h2 id="home-notice">{sel.title}</h2>
              <button type="button" className={s.close} onClick={() => box.current?.close()}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.15" strokeLinecap="round" aria-hidden><path d="M19 19L5 5M19 5L5 19" /></svg>Close
              </button>
            </header>
            <div className={s.read}>
              <dl className={s.facts}>{sel.by && <div><dt>From</dt><dd><StaffName id={sel.by.id} name={sel.by.name} size={24} /></dd></div>}<div><dt>Sent</dt><dd>{day(sel.date)}</dd></div></dl>
              <p>{sel.body}</p>
              <Attachments items={attachmentsOf(sel)} />
            </div>
            <footer><Btn href={href} className="w-full justify-center">All notices</Btn></footer>
          </div>
        )}
      </dialog>
    </>
  );
}
