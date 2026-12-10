import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnGhost, btnPrimary, inputCls, labelCls, Status, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { markPlacementClearance } from "./actions";

export const metadata = { title: "Clearance" };

type Row = { id: number; run_id: number; student_id: number; name: string; admission_no: string; status: "pending" | "clear" | "due";
  amount: number | null; note: string | null; manual: boolean; at: string | null };
type Run = { id: number; batch: string; campus: string; closes_on: string | null };
type Data = { can: boolean; can_mark?: boolean; campuses?: number; runs?: Run[]; rows?: Row[] };

// Placement cell no-dues clearance (0945): final-year students whose clearance the Registrar has started in CampusTwin, on
// the campuses linked to this placement cell. Cleared unless the cell marks a student (a bond, documents not handed in).
// The student sees one combined status in CampusTwin.
export default async function PlacementClearance({ searchParams }: { searchParams: Promise<{ show?: string; run?: string }> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const { data, error } = await loose(ctx.db).rpc("clearance_list", { p_org: ctx.org.id, p_refresh: false });
  const d = (error ? { can: false } : data ?? { can: false }) as Data;
  const runs = d.runs ?? [];
  const runId = Number(sp.run) || null;
  const all = (d.rows ?? []).filter((r) => !runId || r.run_id === runId);
  const rows = sp.show === "all" ? all : all.filter((r) => r.status !== "clear");
  const canMark = !!d.can_mark && !ctx.readOnly;
  const many = new Set(runs.map((r) => r.campus)).size > 1;
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ show: sp.show, run: sp.run, ...o }).filter(([, v]) => v) as [string, string][]);
    return `/office/clearance${p.size ? `?${p}` : ""}`;
  };
  return (
    <>
      <PageHeader title="Clearance" sub="Placement cell no dues for students leaving. They see the result in CampusTwin." />
      {!d.can || !d.campuses ? <Empty>This placement cell is not linked to a campus yet.</Empty> : !runs.length ? <Empty>No clearance is open. The Registrar starts it in CampusTwin for a final-year batch.</Empty> : (
        <div className="space-y-4">
          <div className={kpiStrip}>
            <Kpi label="Students" value={all.length} />
            <Kpi label="Not cleared" value={all.filter((r) => r.status === "due").length} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Link href={q({ show: sp.show === "all" ? undefined : "all" })} className={btnGhost}>{sp.show === "all" ? "Only not cleared" : "Show everyone"}</Link>
            {runs.length > 1 && runs.map((r) => (
              <Link key={r.id} href={q({ run: runId === r.id ? undefined : String(r.id) })} className={`rounded-md border px-2 py-1 ${runId === r.id ? "border-cx-text font-medium" : "border-cx-line text-cx-text-2"}`}>{many ? `${r.campus}: ` : ""}{r.batch}</Link>
            ))}
            {runs[0]?.closes_on && <span className="text-cx-muted">Clear by {fmtDate(runs[0].closes_on)}</span>}
          </div>
          <ActionForm action={markPlacementClearance} className="space-y-4">
            <Section flush>
              {rows.length ? (
                <Table head={[{ label: "" }, { label: "Student" }, { label: "Status" }, { label: "Reason" }]}>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className={`${td} w-8`}>{canMark && <input type="checkbox" name="item" value={r.id} aria-label={`Tick ${r.name}`} className="h-4 w-4 accent-cx-text" />}</td>
                      <td className={td}><span className="font-medium text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.admission_no}</span></td>
                      <td className={td}>{r.status === "clear" ? <Status tone="ok">Cleared</Status> : r.status === "due" ? <Status tone="bad">Not cleared{r.amount ? ` ${inr(r.amount)}` : ""}</Status> : <Status tone="off">Waiting</Status>}</td>
                      <td className={`${td} max-w-80 text-[13px]`}>{r.note ?? ""}</td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty>{all.length ? "Everyone here is cleared. Show everyone to mark a student not cleared." : "No students in the open clearance."}</Empty>}
            </Section>
            {canMark && rows.length > 0 && (
              <Section title="Mark ticked students">
                <div className="grid gap-3 sm:grid-cols-[180px_140px_1fr_auto] sm:items-end">
                  <div><label htmlFor="cl-status" className={labelCls}>Mark as</label>
                    <select id="cl-status" name="status" required defaultValue="due" className={inputCls}>
                      <option value="clear">Cleared</option><option value="due">Not cleared</option><option value="automatic">Back to automatic</option>
                    </select></div>
                  <div><label htmlFor="cl-amount" className={labelCls}>Amount due (₹)</label><input id="cl-amount" name="amount" inputMode="decimal" className={inputCls} /></div>
                  <div><label htmlFor="cl-note" className={labelCls}>Note</label><input id="cl-note" name="note" maxLength={300} placeholder="Offer letter copy not handed in" className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Saving">Save</Submit>
                </div>
              </Section>
            )}
          </ActionForm>
        </div>
      )}
    </>
  );
}
