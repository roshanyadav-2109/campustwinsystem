"use client";
/* eslint-disable @next/next/no-img-element -- Cloudinary already serves sized, compressed images */
import { useRef, useState } from "react";
import Link from "@/components/ui/hover-link";
import { Btn, Face } from "@/ui/parts";
import { Icon } from "./icon";
import { cldImage } from "@/lib/cloudinary-url";
import type { HomeNotice } from "./home-data";
import { UrgentMark } from "./signs";
import s from "./home.module.css";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MON[m - 1]} ${y}`; };

// Urgent notices and courses short of attendance first, then the latest. A notice opens at the side of the page.
export function NoticesList({ items, alerts, href }: { items: HomeNotice[]; alerts: { text: string; href: string }[]; href: string }) {
  const [sel, setSel] = useState<HomeNotice | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  const open = (n: HomeNotice) => { setSel(n); box.current?.showModal(); };
  const urgent = items.filter((n) => n.urgent), rest = items.filter((n) => !n.urgent);
  const go = <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>;
  const line = (n: HomeNotice) => (
    <li key={n.id}>
      <button type="button" className={s.msg} onClick={() => open(n)} aria-haspopup="dialog">
        {n.urgent ? <UrgentMark label="Urgent" /> : n.by ? <span aria-hidden><Face name={n.by.name} size={32} /></span> : <span className={s.orb} aria-hidden />}
        <span className={n.urgent ? s.hot : undefined} title={n.title}>{n.title}</span>{go}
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
              <dl className={s.facts}>{sel.by && <div><dt>From</dt><dd>{sel.by.name}</dd></div>}<div><dt>Sent</dt><dd>{day(sel.date)}</dd></div></dl>
              {sel.imageUrl && <img src={cldImage(sel.imageUrl, "c_limit,w_900,q_auto,f_auto")} alt="" />}
              <p>{sel.body}</p>
            </div>
            <footer><Btn href={href} className="w-full justify-center">All notices</Btn></footer>
          </div>
        )}
      </dialog>
    </>
  );
}
