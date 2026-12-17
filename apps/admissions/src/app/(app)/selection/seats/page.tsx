import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { QUOTA, QUOTAS, SEAT_CAT, SEAT_CATS, type SeatRow } from "@/lib/selection";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deleteSeat, saveSeat, seatPreset } from "../actions";

export const metadata = { title: "Seats" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function SeatFields({ programmeId, r }: { programmeId: number; r?: SeatRow }) {
  const k = r ? `-${r.seat_id}` : `-new${programmeId}`;
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      {r && <input type="hidden" name="id" value={r.seat_id} />}
      <input type="hidden" name="programme_id" value={programmeId} />
      <div><label htmlFor={`q${k}`} className={labelCls}>Quota<Req /></label>
        <select id={`q${k}`} name="quota" required defaultValue={r?.quota ?? "institute"} className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`c${k}`} className={labelCls}>Category<Req /></label>
        <select id={`c${k}`} name="category" required defaultValue={r?.category ?? "open"} className={inputCls}>{SEAT_CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`s${k}`} className={labelCls}>Seats<Req /></label><input id={`s${k}`} name="seats" type="number" min={0} max={20000} required defaultValue={r?.seats ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 self-end pb-2 text-[13.5px] text-cx-text"><input type="checkbox" name="supernumerary" defaultChecked={r?.supernumerary ?? false} className="h-4 w-4 accent-cx-text" /> Extra seats (on top of the intake)</label>
      <div className="sm:col-span-4"><label htmlFor={`n${k}`} className={labelCls}>Note</label><input id={`n${k}`} name="note" maxLength={200} defaultValue={r?.note ?? ""} className={inputCls} /></div>
    </div>
  );
}

// The seat matrix of the current cycle: programme, quota, category. Everyone in the office reads it; heads change it.
export default async function Seats() {
  const ctx = await requireOffice();
  const [{ data }, programmes] = await Promise.all([loose(ctx.db).rpc("seat_position", { p_org: ctx.org.id, p_programme: null }), programmesOf(ctx)]);
  const rows = (data ?? []) as SeatRow[];
  return (
    <div className="max-w-[1040px] space-y-4">
      <PageHeader title="Seats" sub="Open seats are for everyone. Reserved seats are for a category. Extra seats are on top of the intake (for example the 5% for people with a disability, or fee-waiver seats)." />
      {programmes.length ? programmes.map((p) => {
        const mine = rows.filter((r) => r.programme_id === p.id);
        const quotas = [...new Set(mine.map((r) => r.quota))];
        const total = mine.filter((r) => !r.supernumerary).reduce((a, r) => a + r.seats, 0);
        const taken = mine.reduce((a, r) => a + r.taken, 0);
        return (
          <Section key={p.id} title={p.name} desc={mine.length ? `${total} seats in the intake · ${taken} given` : undefined} flush={mine.length > 0}>
            {mine.length ? quotas.map((q) => (
              <div key={q}>
                <p className="border-b border-cx-line bg-cx-raised px-5 py-2 text-[12.5px] font-medium text-cx-text-2">{QUOTA[q] ?? q} quota</p>
                <Table head={[{ label: "Category" }, { label: "Seats", right: true }, { label: "Kind" }, { label: "Given", right: true }, { label: "Left", right: true }, { label: "" }]}>
                  {mine.filter((r) => r.quota === q).map((r) => (
                    <tr key={r.seat_id} className="align-top">
                      <td className={td}><span className="text-cx-text">{SEAT_CAT[r.category] ?? r.category}</span>{r.note && <span className="block text-[12.5px] text-cx-muted">{r.note}</span>}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.seats}</td>
                      <td className={td}>{r.supernumerary ? "Extra seats" : "In the intake"}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.taken}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.vacant}</td>
                      <td className={`${td} text-right`}>
                        {ctx.isHead && (
                          <details className="text-left">
                            <summary className={`${btnGhost} cursor-pointer list-none`}>Edit</summary>
                            <div className="mt-3 w-[min(640px,80vw)] rounded-md border border-cx-line bg-cx-card p-4">
                              <ActionForm action={saveSeat} className="space-y-3"><SeatFields programmeId={p.id} r={r} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                              <ActionForm action={deleteSeat} className="mt-3"><input type="hidden" name="id" value={r.seat_id} /><Submit className={btnQuiet} pending="Removing">Remove this row</Submit></ActionForm>
                            </div>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            )) : <Empty>No seats set for this programme.</Empty>}
            {ctx.isHead && (
              <div className={`space-y-3 ${mine.length ? "border-t border-cx-line p-5" : "mt-1"}`}>
                <details>
                  <summary className={`${btnGhost} cursor-pointer list-none`}>Fill with the central pattern</summary>
                  <ActionForm action={seatPreset} className="mt-3 grid gap-3 rounded-md border border-cx-line p-4 sm:grid-cols-3">
                    <input type="hidden" name="programme_id" value={p.id} />
                    <div><label htmlFor={`pi-${p.id}`} className={labelCls}>Total intake<Req /></label><input id={`pi-${p.id}`} name="intake" type="number" min={1} max={20000} required defaultValue={p.intake ?? ""} className={inputCls} /></div>
                    <div><label htmlFor={`pq-${p.id}`} className={labelCls}>Quota<Req /></label>
                      <select id={`pq-${p.id}`} name="quota" required defaultValue="institute" className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                    <label className="flex items-center gap-2 self-end pb-2 text-[13.5px] text-cx-text"><input type="checkbox" name="tfws" className="h-4 w-4 accent-cx-text" /> Add fee-waiver seats (5%)</label>
                    <p className="text-[12.5px] text-cx-muted sm:col-span-3">OBC 27%, SC 15%, ST 7.5%, EWS 10%, the rest open, and 5% extra for people with a disability. Rows where seats are already given are kept.</p>
                    <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Filling">Fill seats</Submit></div>
                  </ActionForm>
                </details>
                <details>
                  <summary className={`${btnGhost} cursor-pointer list-none`}>Add a row</summary>
                  <ActionForm action={saveSeat} className="mt-3 space-y-3 rounded-md border border-cx-line p-4"><SeatFields programmeId={p.id} /><Submit className={btnPrimary} pending="Adding">Add row</Submit></ActionForm>
                </details>
              </div>
            )}
          </Section>
        );
      }) : <Section><Empty>Add programmes first (Set-up, Programmes).</Empty></Section>}
    </div>
  );
}
