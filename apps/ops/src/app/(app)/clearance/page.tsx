import Link from "next/link";
import { getOpsCtx, seesArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnGhost, btnPrimary, inputCls, labelCls, Status, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { checkAgain, markClearance } from "./actions";

export const metadata = { title: "Clearance" };

type Row = { id: number; run_id: number; student_id: number; name: string; admission_no: string; dept: string; status: "pending" | "clear" | "due";
  amount: number | null; note: string | null; auto_note: string | null; manual: boolean; by: string | null; at: string | null };
type Run = { id: number; batch: string; campus: string; closes_on: string | null; refreshed_at: string | null };
type Data = { can: boolean; can_mark?: boolean; markable?: true | number[]; runs?: Run[]; rows?: Row[] };

const AREA_LABEL = { hostel: "Hostel", mess: "Mess", transport: "Transport" } as const;
type Area = keyof typeof AREA_LABEL;
const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

// No-dues clearance (0945): final-year students whose clearance the Registrar has started in CampusTwin. Hostel, mess and
// transport mark here; the student sees one combined status in CampusTwin. Dues already on record are filled in (room not
// vacated, mess bills unpaid, bus route or pass); a mark here stands until set back to automatic.
export default async function Clearance({ searchParams }: { searchParams: Promise<{ area?: string; show?: string; run?: string }> }) {
  const ctx = await getOpsCtx();
  const sp = await searchParams;
  const areas = (Object.keys(AREA_LABEL) as Area[]).filter((a) => seesArea(ctx, a));
  const area: Area | undefined = areas.includes(sp.area as Area) ? (sp.area as Area) : areas[0];
  if (!area) return <><PageHeader title="Clearance" /><Empty>Clearance is for hostel, mess and transport staff.</Empty></>;
  const { data } = await loose(ctx.db).rpc("ops_clearance", { p_area: area, p_refresh: false });
  const d = (data ?? { can: false }) as Data;
  const runs = d.runs ?? [];
  const runId = Number(sp.run) || null;
  const all = (d.rows ?? []).filter((r) => !runId || r.run_id === runId);
  const rows = sp.show === "all" ? all : all.filter((r) => r.status !== "clear");
  const canMark = !!d.can_mark && !ctx.readOnly;
  const mine = (r: Row) => d.markable === true || (Array.isArray(d.markable) && d.markable.includes(r.student_id));
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ area, show: sp.show, run: sp.run, ...o }).filter(([, v]) => v) as [string, string][]);
    return `/clearance?${p}`;
  };
  return (
    <>
      <PageHeader title="Clearance" sub="No dues for students leaving. They see the result in CampusTwin." />
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {areas.map((a) => (
          <Link key={a} href={q({ area: a, run: undefined })} aria-current={a === area ? "page" : undefined}
            className={`rounded-md border px-2.5 py-1 text-[13px] ${a === area ? "border-cx-text bg-cx-raised font-medium" : "border-cx-line text-cx-text-2 hover:border-cx-line-strong"}`}>{AREA_LABEL[a]}</Link>
        ))}
      </div>
      {!d.can ? <Empty>You do not look after {AREA_LABEL[area].toLowerCase()} students here.</Empty> : !runs.length ? <Empty>No clearance is open. The Registrar starts it in CampusTwin for a final-year batch.</Empty> : (
        <div className="space-y-4">
          <div className={kpiStrip}>
            <Kpi label="Students" value={all.length} />
            <Kpi label="Not cleared" value={all.filter((r) => r.status === "due").length} />
            <Kpi label="Amount due" value={inr(all.reduce((a, r) => a + (r.status === "due" ? Number(r.amount ?? 0) : 0), 0))} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Link href={q({ show: sp.show === "all" ? undefined : "all" })} className={btnGhost}>{sp.show === "all" ? "Only not cleared" : "Show everyone"}</Link>
            {runs.length > 1 && runs.map((r) => (
              <Link key={r.id} href={q({ run: runId === r.id ? undefined : String(r.id) })} className={`rounded-md border px-2 py-1 ${runId === r.id ? "border-cx-text font-medium" : "border-cx-line text-cx-text-2"}`}>{r.batch}</Link>
            ))}
            {canMark && <ActionForm action={checkAgain}><input type="hidden" name="area" value={area} /><Submit className={btnGhost} pending="Checking">Check dues again</Submit></ActionForm>}
            {runs[0]?.closes_on && <span className="text-cx-muted">Clear by {fmtDate(runs[0].closes_on)}</span>}
          </div>
          <ActionForm action={markClearance} className="space-y-4">
            <input type="hidden" name="area" value={area} />
            <Section flush>
              {rows.length ? (
                <Table head={[{ label: "" }, { label: "Student" }, { label: "Status" }, { label: "Reason" }]}>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className={`${td} w-8`}>{canMark && mine(r) && <input type="checkbox" name="item" value={r.id} aria-label={`Tick ${r.name}`} className="h-4 w-4 accent-cx-text" />}</td>
                      <td className={td}><span className="font-medium text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.admission_no}</span></td>
                      <td className={td}>{r.status === "clear" ? <Status tone="ok">Cleared</Status> : r.status === "due" ? <Status tone="bad">Not cleared{r.amount ? ` ${inr(r.amount)}` : ""}</Status> : <Status tone="off">Waiting</Status>}
                        {r.manual && <span className="block text-[12px] text-cx-muted">marked{r.at ? ` ${fmtDate(r.at.slice(0, 10))}` : ""}</span>}</td>
                      <td className={`${td} max-w-80 text-[13px]`}>{r.note ?? ""}{r.manual && r.auto_note && r.auto_note !== r.note ? <span className="block text-[12px] text-cx-muted">On record: {r.auto_note}</span> : null}</td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty>{all.length ? "Everyone here is cleared." : "No students in the open clearance."}</Empty>}
            </Section>
            {canMark && rows.length > 0 && (
              <Section title="Mark ticked students">
                <div className="grid gap-3 sm:grid-cols-[180px_140px_1fr_auto] sm:items-end">
                  <div><label htmlFor="cl-status" className={labelCls}>Mark as</label>
                    <select id="cl-status" name="status" required defaultValue="clear" className={inputCls}>
                      <option value="clear">Cleared</option><option value="due">Not cleared</option><option value="automatic">Back to automatic</option>
                    </select></div>
                  <div><label htmlFor="cl-amount" className={labelCls}>Amount due (₹)</label><input id="cl-amount" name="amount" inputMode="decimal" className={inputCls} /></div>
                  <div><label htmlFor="cl-note" className={labelCls}>Note</label><input id="cl-note" name="note" maxLength={300} placeholder="Room key not returned" className={inputCls} /></div>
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
