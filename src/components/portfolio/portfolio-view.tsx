import { StatusDot, day } from "@/components/graduation/bits";

// Read-only portfolio, grouped by section. Used by parents, staff, the print view and the shared link.
export const SECTIONS = [
  ["project", "Projects"], ["certificate", "Certificates"], ["achievement", "Achievements"], ["activity", "Activities and clubs"],
  ["internship", "Internships"], ["publication", "Publications"], ["skill", "Skills"],
] as const;
export const VIS: Record<string, string> = { private: "Only me", institution: "Institution", shared: "Shared by link" };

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

export function PortfolioView({ items, fileSlot, actionSlot, showVisibility = false, empty = "Nothing in this portfolio yet." }: {
  items: ViewItem[]; fileSlot?: (it: ViewItem) => React.ReactNode; actionSlot?: (it: ViewItem) => React.ReactNode; showVisibility?: boolean; empty?: string;
}) {
  if (!items.length) return <p className="text-[13.5px] text-ink-500">{empty}</p>;
  return (
    <div className="space-y-5">
      {SECTIONS.map(([k, label]) => {
        const list = items.filter((i) => i.section === k);
        if (!list.length) return null;
        return (
          <section key={k} className="break-inside-avoid">
            <h2 className="mb-2 text-[16px] font-semibold text-ink-900">{label}</h2>
            <ul className="divide-y divide-hair rounded-md border border-hair bg-surface">
              {list.map((it) => (
                <li key={it.id} className="break-inside-avoid px-4 py-3 text-[13.5px]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-ink-900">{it.title}</div>
                      <div className="text-ink-500">{[it.organisation, period(it.started_on, it.ended_on)].filter(Boolean).join(", ")}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {it.verified ? <StatusDot tone="ok">Verified by the institution</StatusDot> : null}
                      {showVisibility && it.visibility && <span className="text-[12px] text-muted">{VIS[it.visibility]}</span>}
                    </div>
                  </div>
                  {it.description && <p className="mt-1 whitespace-pre-line text-ink-700">{it.description}</p>}
                  {(it.link_url || it.has_file) && (
                    <div className="mt-1 flex flex-wrap gap-3 print:hidden">
                      {it.link_url && <a href={it.link_url} target="_blank" rel="noopener noreferrer nofollow" className="text-[#0b57d0] hover:underline">Open link</a>}
                      {it.has_file && fileSlot?.(it)}
                    </div>
                  )}
                  {it.link_url && <div className="hidden text-[12px] text-ink-500 print:block">{it.link_url}</div>}
                  {actionSlot && <div className="mt-2 print:hidden">{actionSlot(it)}</div>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
