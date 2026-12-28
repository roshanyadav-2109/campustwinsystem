/* eslint-disable @typescript-eslint/no-explicit-any */
import { gateScope, startOfTodayIso } from "@/lib/frontdesk/data";
import { UnitSwitch } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, Status } from "@/components/ui";
import { Card, Columns } from "@/components/charts";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime } from "@/lib/format";
import { gateManual } from "./actions";
import { ScanClient } from "./scan-client";
import { KeepFields } from "@/components/keep-fields";
import { ActBtn } from "@/lib/library/buttons";

export const metadata = { title: "Gate scan" };

const SUBJECT: Record<string, string> = { student: "Student", staff: "Staff", visitor: "Visitor", vehicle: "Vehicle", other: "Other" };

export default async function GatePage({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await gateScope(await searchParams, "gate");
  if (!s.unit) return (<><PageHeader title="Gate scan" /><Section><Empty>No gate yet. Ask the office to add you under Units.</Empty></Section></>);
  const { data } = await s.ldb.schema("ops").from("gate_log").select("id, at, direction, subject, label, vehicle_no, result, note, source")
    .eq("ops_unit_id", s.unit.id).gte("at", startOfTodayIso()).order("at", { ascending: false }).limit(200);
  const rows = (data ?? []) as any[];
  const school = !s.ctx.school.higherEd;
  // vehicles whose latest movement today is "in": one tap writes them out again with the same name and number
  const seen = new Set<string>();
  const inside: any[] = [];
  for (const r of rows) {
    if (r.subject !== "vehicle") continue;
    const k = (r.vehicle_no || r.label || "").toUpperCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (r.direction === "in") inside.push(r);
  }
  const hourOf = (iso: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));
  const hs = rows.map((r) => hourOf(r.at));
  const first = hs.length ? Math.min(...hs) : 0;
  const hours = Array.from({ length: hs.length ? Math.max(...hs) - first + 1 : 0 }, (_, i) => {
    const at = rows.filter((_r, j) => hs[j] === first + i);
    return { label: `${first + i}:00`, a: at.filter((r) => r.direction === "in").length, b: at.filter((r) => r.direction !== "in").length };
  });
  return (
    <>
      <PageHeader title="Gate scan" sub={school ? "Students going out need an approved pick-up pass." : undefined} />
      <UnitSwitch units={s.units} current={s.unit.id} base="/gate" label="Gate" />
      {s.canAct && (
        <div className="mb-4 grid gap-4 lg:grid-cols-[3fr_2fr]">
          <Section><ScanClient key={s.unit.id} unit={s.unit.id} school={school} /></Section>
          <Section title="By hand" desc="Vehicles, deliveries, no card.">
            <ActionForm action={gateManual} reset className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="unit" value={s.unit.id} />
              <div><label className={labelCls} htmlFor="m-dir">Way</label><select id="m-dir" name="direction" className={inputCls}><option value="in">In</option><option value="out">Out</option></select></div>
              <div><label className={labelCls} htmlFor="m-sub">Who</label><select id="m-sub" name="subject" className={inputCls}><option value="vehicle">Vehicle</option><option value="visitor">Visitor</option><option value="other">Other</option></select></div>
              <div><label className={labelCls} htmlFor="m-lab">Name or what</label><input required id="m-lab" name="label" maxLength={120} placeholder="Water tanker" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="m-veh">Vehicle number</label><input id="m-veh" name="vehicle" maxLength={20} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="m-note">Note</label><input id="m-note" name="note" maxLength={200} className={inputCls} /></div>
              <div><Submit className={btnPrimary}>Record</Submit></div>
              <KeepFields names={["direction", "subject"]} />
            </ActionForm>
            {inside.length > 0 && (
              <div className="mt-4 pt-3">
                <p className="mb-2 text-[12.5px] font-medium text-cx-text-2">Vehicles inside ({inside.length})</p>
                <ul className="space-y-1.5">
                  {inside.slice(0, 30).map((r) => (
                    <li key={r.id} className="flex items-center gap-2 text-[13.5px]">
                      <span className="min-w-0 flex-1 truncate text-cx-text">{r.label}{r.vehicle_no ? <span className="ml-1 text-cx-muted">{r.vehicle_no}</span> : null} <span className="text-[12.5px] text-cx-muted">in {fmtTime(r.at)}</span></span>
                      <ActBtn action={gateManual} fields={{ unit: s.unit!.id, direction: "out", subject: "vehicle", label: r.label || r.vehicle_no || "Vehicle", vehicle: r.vehicle_no ?? "" }} label="Out" />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>
        </div>
      )}
      {rows.length > 0 && rows.length < 200 && (
        <div className="mb-6"><Card title="Through the gate by hour"><Columns rows={hours} a="In" b="Out" label="Through the gate by hour" height={150} /></Card></div>
      )}
      <Section flush title={`Today at ${s.unit.name}`}>
        {!rows.length ? <Empty>Nothing yet today.</Empty> : (
          <Table head={[{ label: "Time" }, { label: "Way" }, { label: "Who" }, { label: "Name" }, { label: "Note" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{fmtTime(r.at)}</td>
                <td className={td}>{r.direction === "in" ? "In" : "Out"}</td>
                <td className={td}>{SUBJECT[r.subject] ?? r.subject}</td>
                <td className={td}>{r.label}{r.vehicle_no ? <span className="ml-1 text-[12.5px] text-cx-muted">{r.vehicle_no}</span> : null}</td>
                <td className={td}>{r.result === "flagged" ? <Status tone="bad">{r.note ?? "Flagged"}</Status> : (r.note ?? "")}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
