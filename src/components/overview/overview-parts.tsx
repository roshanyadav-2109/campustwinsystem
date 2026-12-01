import type { Figure, SectionView, Tone } from "@/lib/overview-format";

// Institution overview pieces (LINK-E), on the Eternity design tokens so the CampusTwin screen and the console look the
// same: flat 1 px cards, one action blue, status colours only for status (dot + word), meter lists, no pies.
const DOT: Record<Tone, string> = { ok: "bg-[#16a34a]", warn: "bg-[#d97706]", bad: "bg-[#dc2626]" };
const WORD: Record<Tone, string> = { ok: "text-[#16a34a]", warn: "text-[#b45309]", bad: "text-[#dc2626]" };

export function OvCard({ title, from, right, children }: { title: string; from?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[10px] border border-[#e4e4e7] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e4e7] px-5 py-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold leading-6 text-[#18181b]">{title}</h2>
          {from && <p className="text-[12px] text-[#71717a]">From {from}</p>}
        </div>
        {right && <div className="flex shrink-0 items-center gap-3 text-[13px]">{right}</div>}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export function FigureGrid({ figures, compact }: { figures: Figure[]; compact?: boolean }) {
  return (
    <dl className={`grid gap-x-6 gap-y-4 ${compact ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 md:grid-cols-3 xl:grid-cols-5"}`}>
      {figures.map((f) => (
        <div key={f.label} className="min-w-0">
          <dt className="text-[13px] text-[#71717a]">{f.label}</dt>
          <dd className={`${compact ? "text-[18px] leading-7" : "text-[24px] leading-8"} font-semibold tabular-nums text-[#18181b]`}>{f.value}</dd>
          {f.status && f.tone && (
            <dd className={`mt-0.5 flex items-center gap-1.5 text-[12px] font-medium ${WORD[f.tone]}`}>
              <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT[f.tone]}`} />{f.status}
            </dd>
          )}
          {f.sub && <dd className="mt-0.5 text-[12px] leading-4 text-[#71717a]">{f.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

// Meter list: label, a single-hue bar scaled to the largest row, the number. Hover shows the exact value.
export function MeterList({ title, rows }: NonNullable<SectionView["meters"]>) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-medium text-[#52525b]">{title}</h3>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-[13px]" title={`${r.label}: ${r.text}`}>
            <span className="truncate text-[#18181b]">{r.label}</span>
            <span className="h-2 rounded-full bg-[#f1f1f2]">
              <span className="block h-2 rounded-full bg-[#0b57d0]" style={{ width: `${Math.max(r.value > 0 ? 2 : 0, (100 * r.value) / max)}%` }} />
            </span>
            <span className="tabular-nums text-[#52525b]">{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SectionBody({ view, compact }: { view: SectionView; compact?: boolean }) {
  return (
    <div className="space-y-5">
      <FigureGrid figures={view.figures} compact={compact} />
      {view.meters && !compact && <MeterList {...view.meters} />}
      {view.note && <p className="text-[12px] text-[#71717a]">{view.note}</p>}
    </div>
  );
}

export function SectionSkeleton() {
  return <div className="h-[168px] animate-pulse rounded-[10px] border border-[#e4e4e7] bg-white" />;
}
