/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Status, btnGhost, inputBase, labelCls, linkCls } from "@/components/ui";
import { requireDesk, fleet, staffOptions, SHIFT_LABEL } from "@/lib/transport/data";
import { addDays, fmtShort, isoWeekday, todayIST } from "@/lib/transport/days";
import { saveDuty } from "../actions";

export const metadata = { title: "Duty roster" };
type SP = Promise<Record<string, string | string[] | undefined>>;

// Who drives and conducts each run, day by day. A run keeps its regular crew (Buses and crew) unless a day has a
// relief crew or is marked not running. A relief conductor gets the crew console for that day only (0317).
export default async function RosterPage({ searchParams }: { searchParams: SP }) {
  const t = await requireDesk();
  const sp = await searchParams;
  const raw = String(sp.from ?? "");
  const from = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayIST();
  const to = addDays(from, 6);
  const [{ data, error }, staff, f] = await Promise.all([
    t.ldb.rpc("ops_duty_roster", { p_from: from, p_to: to }), staffOptions(t), fleet(t),
  ]);
  const rows = (data ?? []) as any[];
  const writeRoutes = new Set(f.routes.filter((r) => t.writeGroups.some((g) => g.id === r.ops_unit_id)).map((r) => r.id));
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const runs = [...new Map(rows.map((r) => [r.bus_assignment_id, r])).values()];
  const sel = inputBase + " w-full";
  const opts = (
    <>
      <option value="">None</option>
      {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </>
  );

  return (
    <div>
      <PageHeader title="Duty roster" sub={`${fmtShort(from)} to ${fmtShort(to)}`}>
        <Link href={`/transport/roster?from=${addDays(from, -7)}`} className={btnGhost}>Previous week</Link>
        <Link href="/transport/roster" className={btnGhost}>This week</Link>
        <Link href={`/transport/roster?from=${addDays(from, 7)}`} className={btnGhost}>Next week</Link>
      </PageHeader>
      {error && <p className="mb-3 text-[13px] text-cx-bad">The roster could not be loaded.</p>}
      {runs.length === 0 ? <Section><Empty>No runs this year on your routes.</Empty></Section> : runs.map((run) => (
        <div key={run.bus_assignment_id} className="mb-4">
          <Section title={`${run.bus_code} · ${run.route_code} ${run.route_name}`} flush>
            <ul className="divide-y divide-cx-line">
              {days.flatMap((d) => ["morning", "afternoon"].map((sh) => {
                const x = rows.find((r) => r.bus_assignment_id === run.bus_assignment_id && r.on_date === d && r.shift === sh);
                if (!x) return null;
                const sunday = isoWeekday(d) === 7;
                const changed = x.status === "planned";
                return (
                  <li key={d + sh} className={`px-5 py-2.5 ${sunday ? "bg-cx-raised" : ""}`}>
                    {writeRoutes.has(run.route_id) && !t.readOnly && staff.length ? (
                      <ActionForm action={saveDuty} className="grid items-end gap-2 [grid-template-columns:150px_repeat(auto-fit,minmax(140px,1fr))]">
                        <input type="hidden" name="run" value={x.bus_assignment_id} /><input type="hidden" name="day" value={d} /><input type="hidden" name="shift" value={sh} />
                        <div className="text-[13px]"><p className="font-medium text-cx-text">{fmtShort(d)}</p><p className="text-cx-muted">{SHIFT_LABEL[sh]}</p></div>
                        <div><label className={labelCls}>Driver</label><select name="driver" defaultValue={x.driver_staff_id ?? ""} className={sel}>{opts}</select></div>
                        <div><label className={labelCls}>Conductor</label><select name="conductor" defaultValue={x.conductor_staff_id ?? ""} className={sel}>{opts}</select></div>
                        <div><label className={labelCls}>Note</label><input name="note" defaultValue={x.note ?? ""} maxLength={300} className={sel} /></div>
                        <div><label className={labelCls}>This run</label>
                          <select name="mode" defaultValue={x.status === "cancelled" ? "cancel" : changed ? "relief" : "relief"} className={sel}>
                            <option value="relief">Runs with this crew</option><option value="cancel">Not running</option><option value="regular">Regular crew</option>
                          </select></div>
                        {(() => {
                          // later days of this week with the same run and shift: one save can cover them all
                          const later = days.filter((dd) => dd > d && rows.some((r) => r.bus_assignment_id === run.bus_assignment_id && r.on_date === dd && r.shift === sh));
                          return later.length ? (
                            <label className="flex items-center gap-1.5 text-[12.5px] text-cx-text-2">
                              <input type="checkbox" name="rest" value="1" />Same for the rest of the week ({later.length} more)
                              {later.map((dd) => <input key={dd} type="hidden" name="later" value={dd} />)}
                            </label>
                          ) : null;
                        })()}
                        <div className="flex items-center gap-2"><Submit className={btnGhost}>Save</Submit>
                          {changed && <Status tone="warn">Relief</Status>}{x.status === "cancelled" && <Status tone="bad">Not running</Status>}</div>
                      </ActionForm>
                    ) : (
                      <p className="text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">{fmtShort(d)} {SHIFT_LABEL[sh]}</span> · driver {x.driver_name ?? "none"} · conductor {x.conductor_name ?? "none"}
                        {changed && <> · <Status tone="warn">Relief</Status></>}{x.status === "cancelled" && <> · <Status tone="bad">Not running</Status></>}{x.note && ` · ${x.note}`}</p>
                    )}
                  </li>
                );
              }))}
            </ul>
          </Section>
        </div>
      ))}
      <p className="text-[12.5px] text-cx-muted">Regular crews are set in <Link href="/transport/buses" className={linkCls}>Buses and crew</Link>.</p>
    </div>
  );
}
