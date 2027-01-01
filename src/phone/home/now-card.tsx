"use client";
import { useEffect, useState } from "react";
import { Btn, btnClass } from "@/ui/parts";
import Link from "@/components/ui/hover-link";

export type Slot = { key: string; title: string; sub?: string | null; start: string | null; end: string | null; /** a job for this class */ act?: { label: string; href: string } | null };
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const clock = (hm: string) => { const [h, m] = hm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const minutesNow = () => Math.floor((Date.now() / 60_000 + 330) % 1440); // India time
const long = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}`);

/** The first thing on a phone: the class that is on, or the next one, and what follows it. The page may stay open for hours, so the time moves on. */
export function NowCard({ slots, now: start, href, what }: { slots: Slot[]; now: number; href: string; what: string }) {
  const [now, setNow] = useState(start);
  useEffect(() => { const t = setInterval(() => setNow(minutesNow()), 20_000); return () => clearInterval(t); }, []);
  const timed = slots.filter((p) => p.start && p.end);
  const at = timed.findIndex((p) => toMin(p.start!) <= now && now < toMin(p.end!));
  const on = at >= 0, i = on ? at : timed.findIndex((p) => toMin(p.start!) > now);
  const cur = i >= 0 ? timed[i] : null, then = cur ? timed[i + 1] : null;
  const all = `${slots.length} ${slots.length === 1 ? what : `${what === "class" ? "classe" : what}s`}`;
  // one step for each class of the day: done, on, still to come
  const steps = slots.length <= 12 && <span className="ph-steps" aria-hidden>{(timed.length ? timed : slots).map((p) => <i key={p.key} data-at={!p.end ? undefined : toMin(p.end) <= now ? "done" : toMin(p.start!) <= now ? "on" : undefined} />)}</span>;
  if (!cur) return (
    <Link prefetch={false} href={href} className="ph-now is-row"><span><small>{timed.length ? "Classes" : "Today"}</small><b>{timed.length ? "Done for today" : all}</b>{steps}</span><span className={btnClass(28, "secondary", "ph-btn")}>Schedule</span></Link>
  );
  const gone = now - toMin(cur.start!);
  return (
    <section className="ph-now" aria-label={on ? "Now" : "Next"}>
      <div className="ph-now-top"><em data-on={on ? "" : undefined}>{on ? "Now" : "Next"}</em><span>{on ? `${long(toMin(cur.end!) - now)} left` : `in ${long(-gone)}`}</span></div>
      <Link prefetch={false} href={href}><b>{cur.title}</b></Link>
      <span>{[cur.sub, on ? null : clock(cur.start!)].filter(Boolean).join(", ")}</span>
      {steps}
      {cur.act && <div className="ph-now-act"><Btn kind="primary" href={cur.act.href}>{cur.act.label}</Btn></div>}
      {then && <p><span>{clock(then.start!)}</span>{then.title}</p>}
    </section>
  );
}
