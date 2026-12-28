import { YearPicker } from "@/components/year-picker";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { QUOTA, QUOTAS, SEAT_CAT, SEAT_CATS, type SeatRow } from "@/lib/selection";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Meter, Kpi, kpiStrip, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { deleteSeat, saveSeat, seatPreset } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneSeats } from "@/phone/selection/seats";

export const metadata = { title: "Seats" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function SeatFields({ programmeId, r }: { programmeId: number; r?: SeatRow }) {
  const k = r ? `-${r.seat_id}` : `-new${programmeId}`;
  return (
    <div className="space-y-3">
      {r && <input type="hidden" name="id" value={r.seat_id} />}
      <input type="hidden" name="programme_id" value={programmeId} />
      <div><label htmlFor={`q${k}`} className={labelCls}>Quota<Req /></label>
        <select id={`q${k}`} name="quota" required defaultValue={r?.quota ?? "institute"} className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`c${k}`} className={labelCls}>Category<Req /></label>
        <select id={`c${k}`} name="category" required defaultValue={r?.category ?? "open"} className={inputCls}>{SEAT_CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`s${k}`} className={labelCls}>Seats<Req /></label><input id={`s${k}`} name="seats" type="number" min={0} max={20000} required defaultValue={r?.seats ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="supernumerary" defaultChecked={r?.supernumerary ?? false} className="h-4 w-4 accent-[#1f74dd]" /> Extra seats, on top of the intake</label>
      <div><label htmlFor={`n${k}`} className={labelCls}>Note</label><input id={`n${k}`} name="note" maxLength={200} defaultValue={r?.note ?? ""} className={inputCls} /></div>
    </div>
  );
}

// The seat matrix of the current cycle: programme, quota, category. Everyone in the office reads it; heads change it.
export default async function Seats() {
  const ctx = await requireOffice();
  const [{ data }, programmes] = await Promise.all([loose(ctx.db).rpc("seat_position", { p_org: ctx.org.id, p_programme: null }), programmesOf(ctx)]);
  const rows = (data ?? []) as SeatRow[];
  const sum = (list: SeatRow[], f: (r: SeatRow) => number) => list.reduce((a, r) => a + f(r), 0);
  const actions = (p: (typeof programmes)[number]) => ctx.isHead && (
              <>
                <Panel button="Fill by pattern" title={`${p.name}, central pattern`} label={`Fill ${p.name} with the central pattern`} className={btnGhost}>
                  <ActionForm action={seatPreset} className="space-y-3">
                    <input type="hidden" name="programme_id" value={p.id} />
                    <div><label htmlFor={`pi-${p.id}`} className={labelCls}>Total intake<Req /></label><input id={`pi-${p.id}`} name="intake" type="number" min={1} max={20000} required defaultValue={p.intake ?? ""} className={inputCls} /></div>
                    <div><label htmlFor={`pq-${p.id}`} className={labelCls}>Quota<Req /></label>
                      <select id={`pq-${p.id}`} name="quota" required defaultValue="institute" className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                    <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="tfws" className="h-4 w-4 accent-[#1f74dd]" /> Add fee-waiver seats (5%)</label>
                    <div className="flex flex-wrap gap-1.5">{["OBC 27%", "SC 15%", "ST 7.5%", "EWS 10%", "Open the rest", "Disability 5% extra"].map((x) => <Chip key={x} tone="info">{x}</Chip>)}</div>
                    <p className="text-[12.5px] text-cx-muted">Rows with seats already given are kept.</p>
                    <Submit className={btnPrimary} pending="Filling">Fill seats</Submit>
                  </ActionForm>
                </Panel>
                <Panel button="Add row" title={`${p.name}, add seats`} label={`Add seats to ${p.name}`} className={btnGhost}>
                  <ActionForm action={saveSeat} className="space-y-3"><SeatFields programmeId={p.id} /><Submit className={btnPrimary} pending="Adding">Add row</Submit></ActionForm>
                </Panel>
              </>
            );
  const edit = (r: SeatRow, name: string) => ctx.isHead && (
                                <Panel button="Edit" title={`${name}, ${SEAT_CAT[r.category] ?? r.category}`} label={`Edit ${SEAT_CAT[r.category] ?? r.category} seats`} className={btnGhost}>
                                  <ActionForm action={saveSeat} className="space-y-3"><SeatFields programmeId={r.programme_id} r={r} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                                  <ActionForm action={deleteSeat} className="mt-5"><input type="hidden" name="id" value={r.seat_id} /><Submit className={btnQuiet} pending="Removing">Remove this row</Submit></ActionForm>
                                </Panel>
  );
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Seats"><YearPicker /></PageHeader>
      {rows.length > 0 && (
        <div className={kpiStrip}>
          <Kpi label="Intake seats" value={sum(rows.filter((r) => !r.supernumerary), (r) => r.seats).toLocaleString("en-IN")} />
          <Kpi label="Extra seats" ink="violet" value={sum(rows.filter((r) => r.supernumerary), (r) => r.seats).toLocaleString("en-IN")} />
          <Kpi label="Given" ink="green" value={sum(rows, (r) => r.taken).toLocaleString("en-IN")} />
          <Kpi label="Left" ink="amber" value={sum(rows, (r) => r.vacant).toLocaleString("en-IN")} />
        </div>
      )}
      {phone && programmes.length ? <PhoneSeats programmes={programmes} rows={rows} actions={actions} edit={edit} /> : programmes.length ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {programmes.map((p) => {
            const mine = rows.filter((r) => r.programme_id === p.id);
            const quotas = [...new Set(mine.map((r) => r.quota))];
            return (
              <Section key={p.id} title={p.name} right={actions(p) || undefined} flush={mine.length > 0}>
                {mine.length ? quotas.map((q) => {
                  const list = mine.filter((r) => r.quota === q);
                  return (
                    <div key={q}>
                      <p className="flex items-center gap-3 px-5 pb-2 pt-1 text-[13px] text-cx-text-2">{QUOTA[q] ?? q} quota<span className="max-w-[240px] flex-1"><Meter value={sum(list, (r) => r.taken)} of={sum(list, (r) => r.seats)} label={`${sum(list, (r) => r.taken)} of ${sum(list, (r) => r.seats)} seats given`} /></span></p>
                      <Table head={[{ label: "Category" }, { label: "Given", width: "42%" }, { label: "Left", right: true, hide: true }, ...(ctx.isHead ? [{ label: "", right: true }] : [])]}>
                        {list.map((r) => (
                          <tr key={r.seat_id}>
                            <td className={td}><span className="font-medium">{SEAT_CAT[r.category] ?? r.category}</span>{r.supernumerary && <span className="ml-2"><Chip tone="violet">Extra</Chip></span>}{r.note && <span className="block text-[12.5px] text-cx-muted">{r.note}</span>}</td>
                            <td className={td}><Meter value={r.taken} of={r.seats} label={`${r.taken} of ${r.seats} seats given`} /></td>
                            <td className={`${tdHide} text-right tabular-nums`}>{r.vacant}</td>
                            {ctx.isHead && (
                              <td className={`${td} text-right`}>
                                {edit(r, p.name)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </Table>
                    </div>
                  );
                }) : <p className="text-[13.5px] text-cx-muted">No seats set yet</p>}
              </Section>
            );
          })}
        </div>
      ) : <Section><Empty>Add programmes first</Empty></Section>}
    </div>
  );
}
