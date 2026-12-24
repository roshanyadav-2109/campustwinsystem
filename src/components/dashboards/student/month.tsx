"use client";
import { useState } from "react";
import { Icon } from "./icon";
import s from "./home.module.css";

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const two = (n: number) => String(n).padStart(2, "0");

// The month: a dot under a day that has something on it; its name shows on hover, focus or a press.
export function Month({ days, today, back, ahead }: { days: Record<string, string[]>; today: string; back: number; ahead: number }) {
  const [ty, tm] = today.split("-").map(Number);
  const [move, setMove] = useState(0);
  const first = new Date(Date.UTC(ty, tm - 1 + move, 1)), y = first.getUTCFullYear(), m = first.getUTCMonth();
  const pad = (first.getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return (
    <>
      <div className={s.mon}>
        <h3 aria-live="polite">{MONTH[m]} {y}</h3>
        <button type="button" aria-label="Previous month" disabled={move <= -back} onClick={() => setMove(move - 1)}><Icon name="chevron-left" size={16} /></button>
        <button type="button" aria-label="Next month" disabled={move >= ahead} onClick={() => setMove(move + 1)}><Icon name="chevron-right" size={16} /></button>
      </div>
      <div className={s.wk} aria-hidden>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}</div>
      <div className={s.days}>
        {Array.from({ length: n }, (_, i) => {
          const iso = `${y}-${two(m + 1)}-${two(i + 1)}`, on = days[iso], col = (pad + i) % 7;
          const cur = iso === today ? { "aria-current": "date" as const } : {};
          if (!on) return <span key={iso} style={{ gridColumn: col + 1 }} {...cur}><b>{i + 1}</b></span>;
          const list = on.length > 4 ? [...on.slice(0, 3), `${on.length - 3} more`] : on;
          return (
            <button key={iso} type="button" style={{ gridColumn: col + 1 }} data-side={col < 2 ? "start" : col > 4 ? "end" : undefined} aria-label={`${i + 1} ${MONTH[m]}, ${on.join(", ")}`} {...cur}>
              <b>{i + 1}</b><span className={s.tip} aria-hidden>{list.map((t, k) => <span key={k}>{t}</span>)}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
