import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { numParam } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/empty";
import { PortfolioView, type ViewItem } from "@/components/portfolio/portfolio-view";
import { PrintButton } from "@/components/portfolio/portfolio-controls";
import { day, istToday } from "@/components/graduation/bits";

// A clean page of the portfolio for printing or saving as PDF (the browser's own "Save as PDF").
// What it shows follows the same rules as the portfolio page: the database returns only what this person may read.
export default async function PortfolioPrintPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const denied = await guardTab("/dashboard/portfolio");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const sid = numParam((await searchParams).student) ?? session.studentId;
  if (!sid) return <EmptyState art="no-results" title="Choose a student first" />;
  const supabase = await createClient();
  const [{ data: st }, { data: items }] = await Promise.all([
    supabase.from("student").select("full_name, admission_no").eq("id", sid).maybeSingle(),
    supabase.schema("acad" as never).from("portfolio_item" as never).select("id, section, title, organisation, started_on, ended_on, description, link_url, file_key, file_name, verified_at").eq("student_id", sid).order("section").order("ended_on", { ascending: false, nullsFirst: true }),
  ]);
  if (!st) return <EmptyState art="no-results" title="Student not found" />;
  const view: ViewItem[] = ((items ?? []) as unknown as { id: number; section: string; title: string; organisation: string | null; started_on: string | null; ended_on: string | null; description: string | null; link_url: string | null; file_key: string | null; file_name: string | null; verified_at: string | null }[])
    .map((i) => ({ ...i, has_file: false, verified: !!i.verified_at }));
  const today = istToday();
  return (
    <div className="print-area mx-auto max-w-3xl rounded-md border border-hair bg-surface p-6 print:max-w-none print:p-0">
      <div className="mb-6 flex items-start justify-between gap-4 border-b border-hair pb-4">
        <div>
          <h1 className="text-[22px] font-semibold text-ink-900">{st.full_name}</h1>
          <p className="text-[13.5px] text-ink-500">{session.school.name}{session.school.place ? `, ${session.school.place}` : ""}. Admission no {st.admission_no}.</p>
          <p className="text-[12px] text-muted">Portfolio printed on {day(today)}. Items marked verified were checked by the institution.</p>
        </div>
        <PrintButton />
      </div>
      <PortfolioView items={view} empty="Nothing to print." />
    </div>
  );
}
