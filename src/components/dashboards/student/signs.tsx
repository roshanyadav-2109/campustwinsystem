// Small marks used only by the student home: the round result signs (tick, cross, leave), the urgent mark, and the
// solid arrow beside a figure. Drawn in code; the word goes to screen readers and shows on hover.
import s from "./home.module.css";

export type Sign = "ok" | "no" | "leave";

const D: Record<Sign, string[]> = {
  ok: ["M6.6 12.7l3.6 3.6 7.2-8"],
  no: ["M7.8 7.8l8.4 8.4m0-8.4l-8.4 8.4"],
  leave: ["M8.2 6h7.6a3.6 3.6 0 0 1 3.6 3.6v6.2a3.6 3.6 0 0 1-3.6 3.6H8.2a3.6 3.6 0 0 1-3.6-3.6V9.6A3.6 3.6 0 0 1 8.2 6z", "M4.6 11.2h14.8M8.8 3.8v3.4M15.2 3.8v3.4"],
};

export function SignMark({ sign, word }: { sign: Sign; word: string }) {
  return (
    <span className={`${s.sig} ${s[`sig_${sign}`]}`} role="img" aria-label={word} title={word}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sign === "leave" ? 2.4 : 3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {D[sign].map((d) => <path key={d} d={d} />)}
      </svg>
    </span>
  );
}

export function UrgentMark({ label }: { label: string }) {
  return (
    <svg className={s.urgent} viewBox="0 0 24 24" role="img" aria-label={label}>
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      <path d="M12 7v5.6M12 16.7v.05" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** "▲ 3 points since Unit Test 1": green up, red down; nothing when there is no change. Says what the figure is compared with. */
export function Change({ by, from, unit = "" }: { by: number; from: string; unit?: string }) {
  if (!by) return null;
  const up = by > 0;
  return (
    <>
      <span className={up ? s.up : s.dn}>
        <svg viewBox="0 0 24 24" aria-hidden><path d={up ? "M12 6.5L19 17.5H5z" : "M12 17.5L5 6.5h14z"} fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
        <span className="sr-only">{up ? "Up" : "Down"} </span>{Math.abs(by)}{unit}
      </span>
      <span>since {from}</span>
    </>
  );
}
