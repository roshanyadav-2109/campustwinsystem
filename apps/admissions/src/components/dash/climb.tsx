import { fmtDate } from "@/lib/format";

/** One student's way to admission as a rising graph: a taller bar for each stage, filled up to where they are, with the date and the days it took. */
export function Climb({ steps, at, reached, lost }: { steps: [string, string][]; at: number; reached: Map<string, string>; lost?: string | null }) {
  const day = (k: string) => (reached.has(k) ? new Date(reached.get(k)!).getTime() / 86400000 : null);
  return (
    <ol className="grid min-w-[600px] gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map(([k, n], i) => {
        const done = i <= at, last = i === at, here = day(k), before = steps.slice(0, i).map(([x]) => day(x)).filter((x) => x !== null).pop() ?? null;
        const took = done && here !== null && before !== null ? Math.max(0, Math.round(here - before)) : null;
        const color = !done ? "#eef1f7" : last && lost ? "#ff4d6a" : k === "admitted" ? "linear-gradient(180deg,#34c784,#16a765)" : `linear-gradient(180deg, rgb(124 188 246) ${-20 + i * 4}%, rgb(42 127 216) 45%, rgb(15 92 174) 110%)`;
        return (
          <li key={k} aria-current={last ? "step" : undefined} className="flex min-w-0 flex-col text-center">
            <div className="flex h-[132px] flex-col justify-end">
              {took !== null && <span className="mb-1 block text-[12px] tabular-nums text-cx-text-2">{took === 0 ? "Same day" : took === 1 ? "1 day" : `${took} days`}</span>}
              <span aria-hidden="true" className="block rounded-t-[5px]" style={{ height: 22 + (i * 86) / Math.max(1, steps.length - 1), background: color }} />
            </div>
            <span className={`mt-2 block truncate text-[13px] ${last ? "font-semibold" : done ? "font-medium" : "text-cx-muted"}`}>{n}</span>
            <span className="block min-h-[18px] text-[12px] text-cx-muted">{last && lost ? lost : done && reached.has(k) ? fmtDate(reached.get(k)!.slice(0, 10)) : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}
