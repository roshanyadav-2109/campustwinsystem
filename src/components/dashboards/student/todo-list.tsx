"use client";
import { useState } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "./icon";
import s from "./home.module.css";

export type Todo = { id: number; title: string; subject: string; date: string };
// How much is due and how much is late; pressing a count lists only those.
export function TodoList({ due, late, sameDay, href }: { due: Todo[]; late: Todo[]; sameDay: string | null; href: string }) {
  const [pick, setPick] = useState<"due" | "late">(due.length || !late.length ? "due" : "late");
  const list = pick === "due" ? due : late;
  const shown = list.length > 4 ? list.slice(0, 3) : list;
  return (
    <>
      <div className={s.sum} role="group" aria-label="Show">
        <button type="button" aria-pressed={pick === "due"} onClick={() => setPick("due")}><b>{due.length}</b><span>Due{sameDay ? ` ${sameDay}` : ""}</span></button>
        <button type="button" aria-pressed={pick === "late"} onClick={() => setPick("late")} className={late.length ? s.late : undefined}><b>{late.length}</b><span>Overdue</span></button>
      </div>
      {list.length ? (
        <ul className={s.list}>
          {shown.map((w) => (
            <li key={w.id}>
              <Link prefetch={false} href={href} className={s.row} title={w.subject ? `${w.title}, ${w.subject}` : w.title}>
                <span>{w.title}</span><em>{pick === "due" && sameDay ? "Not submitted" : w.date}</em>
                <span className={s.rd} aria-hidden><Icon name="chevron-right" size={13} /></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className={s.none}>{pick === "due" ? "Nothing due" : "Nothing overdue"}</p>}
      {list.length > shown.length && <Link prefetch={false} href={href} className={s.foot}>All {list.length}<Icon name="chevron-right" size={14} /></Link>}
    </>
  );
}
