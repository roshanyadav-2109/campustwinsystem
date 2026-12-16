// Horizontal bars in one hue (owner rule: one hue per chart). Server-safe.
export function Bars({ rows, unit }: { rows: { label: string; value: number; sub?: string }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-cx-text">{r.label}</span>
            <span className="shrink-0 tabular-nums text-cx-text-2">{r.value.toLocaleString("en-IN")}{unit ? ` ${unit}` : ""}{r.sub ? <span className="ml-2 text-cx-muted">{r.sub}</span> : null}</span>
          </div>
          <div className="h-2 rounded-full bg-cx-raised" aria-hidden="true">
            <div className="h-2 rounded-full bg-[#2563eb]" style={{ width: `${Math.max(r.value ? 2 : 0, Math.round((r.value / max) * 100))}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
