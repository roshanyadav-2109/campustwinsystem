import { StatusDot, day } from "@/components/graduation/bits";

// Read-only portfolio, grouped by section. Used by the print view and the shared link.
export const SECTIONS = [
  ["project", "Projects"], ["certificate", "Certificates"], ["achievement", "Achievements"], ["activity", "Activities and clubs"],
  ["internship", "Internships"], ["publication", "Publications"], ["skill", "Skills"],
] as const;

export type ViewItem = {
  id: number; section: string; title: string; organisation: string | null; started_on: string | null; ended_on: string | null;
  description: string | null; link_url: string | null; has_file: boolean; file_name?: string | null; visibility?: string; verified: boolean; verify_note?: string | null;
};

export function period(a: string | null, b: string | null) {
  if (!a && !b) return "";
  if (a && !b) return `From ${day(a)}`;
  if (!a && b) return day(b);
  return `${day(a)} to ${day(b)}`;
}

export function PortfolioView({ items, fileSlot, empty = "Nothing in this portfolio yet." }: {
  items: ViewItem[]; fileSlot?: (it: ViewItem) => React.ReactNode; empty?: string;
}) {
  if (!items.length) return <p className="text-[14px] text-ink-900">{empty}</p>;
  return (
    <div className="space-y-5">
      {SECTIONS.map(([k, label]) => {
        const list = items.filter((i) => i.section === k);
        if (!list.length) return null;
        return (
          <section key={k} className="break-inside-avoid">
            <h2 className="mb-2 text-[16px] font-semibold text-ink-900">{label}</h2>
            <ul className="space-y-2">
              {list.map((it) => (
                <li key={it.id} className="break-inside-avoid rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-ink-900">{it.title}</div>
                      <div>{[it.organisation, period(it.started_on, it.ended_on)].filter(Boolean).join(", ")}</div>
                    </div>
                    {it.verified && <StatusDot tone="ok">Verified by the institution</StatusDot>}
                  </div>
                  {it.description && <p className="mt-1 whitespace-pre-line">{it.description}</p>}
                  {(it.link_url || it.has_file) && (
                    <div className="mt-1 flex flex-wrap gap-3 print:hidden">
                      {it.link_url && <a href={it.link_url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-[3px]">Open link</a>}
                      {it.has_file && fileSlot?.(it)}
                    </div>
                  )}
                  {it.link_url && <div className="hidden text-[12px] print:block">{it.link_url}</div>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
