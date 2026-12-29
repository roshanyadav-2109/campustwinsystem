export const OUT = "#ef4a5f";
export function Key({ ink, children }: { ink: string; children: React.ReactNode }) {
  return <span className="flex items-center gap-2"><i aria-hidden="true" className="h-3 w-3 rounded-[3px]" style={{ background: ink }} />{children}</span>;
}
/** One amount in two parts: a bar cut where the parts meet, each part named with its amount under it. `bad`: the second part is not good (red). */
export function Split({ a, b, an, bn, bad, fmt }: { a: number; b: number; an: string; bn: string; bad?: boolean; fmt: (n: number) => string }) {
  const all = a + b, two = bad ? OUT : "#f7b844";
  if (!(all > 0)) return null;
  return (
    <span className="block">
      <span aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full">{a > 0 && <span style={{ width: `${(a / all) * 100}%`, background: "#14b866" }} />}{b > 0 && <span className="flex-1" style={{ background: two }} />}</span>
      <span className="mt-2 flex justify-between gap-3 text-[13px]">{a > 0 && <Key ink="#14b866">{an} <b className="font-semibold tabular-nums">{fmt(a)}</b></Key>}{b > 0 && <Key ink={two}>{bn} <b className="font-semibold tabular-nums">{fmt(b)}</b></Key>}</span>
    </span>
  );
}
