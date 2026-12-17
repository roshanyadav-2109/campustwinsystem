// "12 of 40" with a thin bar in one hue. Server-safe.
export function Progress({ done, target, label }: { done: number; target: number | null; label?: string }) {
  if (target == null) return <span className="tabular-nums">{done}</span>;
  const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : done > 0 ? 100 : 0;
  return (
    <div className="min-w-[110px]">
      <span className="tabular-nums">{done} of {target}</span>{label && <span className="sr-only"> {label}</span>}
      <div className="mt-1 h-1.5 rounded-full bg-cx-raised" aria-hidden="true"><div className="h-1.5 rounded-full bg-[#2563eb]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
