/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { gateScope, GATE_TABS } from "@/lib/frontdesk/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputBase, btnGhost, Status } from "@/components/ui";
import { fmtTime, todayIST } from "@/lib/format";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Gate log" };

const SUBJECT: Record<string, string> = { student: "Student", staff: "Staff", visitor: "Visitor", vehicle: "Vehicle", other: "Other" };

// Every movement at a gate for a day; heads can see every gate at once. Kept two years.
export default async function GateLog({ searchParams }: { searchParams: Promise<{ u?: string; d?: string; flagged?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await gateScope(sp, "gate");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : todayIST();
  const allGates = sp.all === "1" && s.units.length > 1;
  let q = s.ldb.schema("ops").from("gate_log").select("id, at, direction, subject, label, vehicle_no, result, note, source, ops_unit_id, by_staff, entry_gate")
    .gte("at", `${day}T00:00:00+05:30`).lt("at", `${day}T23:59:59.999+05:30`).order("at", { ascending: false }).limit(2000);
  if (!allGates && s.unit) q = q.eq("ops_unit_id", s.unit.id);
  if (sp.flagged === "1") q = q.eq("result", "flagged");
  const { data } = s.unit ? await withPeople(s.ldb, q, [staffLink("by_staff", "by")]) : { data: [] };
  const rows = (data ?? []) as any[];
  const unitName = new Map(s.units.map((u) => [u.id, u.name]));
  return (
    <>
      <PageHeader title="Gate log" sub="Every scan, machine punch and hand entry. Students who went out without an approved pass are flagged." />
      <UnitSwitch units={s.units} current={allGates ? null : s.unit?.id ?? null} base="/gate/log" label="Gate" />
      <SectionTabs items={GATE_TABS} at="/gate/log" qs={s.qs} />
      <form action="/gate/log" className="mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="u" value={s.unit?.id ?? ""} />
        <input type="date" name="d" defaultValue={day} aria-label="Day" className={inputBase} />
        <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="flagged" value="1" defaultChecked={sp.flagged === "1"} /> Flagged only</label>
        {s.units.length > 1 && <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="all" value="1" defaultChecked={allGates} /> Every gate</label>}
        <button className={btnGhost}>Show</button>
        {day !== todayIST() && <Link className={btnGhost} href={`/gate/log${s.qs}`}>Today</Link>}
      </form>
      <Section flush title={`${rows.length} movement${rows.length === 1 ? "" : "s"}`}>
        {!rows.length ? <Empty>Nothing recorded.</Empty> : (
          <Table head={[{ label: "Time" }, ...(allGates ? [{ label: "Gate" }] : []), ...(rows.some((r) => r.entry_gate) ? [{ label: "Tablet" }] : []), { label: "Way" }, { label: "Who" }, { label: "Name" }, { label: "Note" }, { label: "By" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{fmtTime(r.at)}</td>
                {allGates && <td className={td}>{unitName.get(r.ops_unit_id) ?? ""}</td>}
                {rows.some((x) => x.entry_gate) && <td className={td}>{r.entry_gate ?? ""}</td>}
                <td className={td}>{r.direction === "in" ? "In" : "Out"}</td>
                <td className={td}>{SUBJECT[r.subject] ?? r.subject}{r.source === "manual" ? <span className="ml-1 text-[12px] text-cx-muted">by hand</span> : r.source === "machine" ? <span className="ml-1 text-[12px] text-cx-muted">machine</span> : null}</td>
                <td className={td}>{r.label}{r.vehicle_no ? <span className="ml-1 text-[12.5px] text-cx-muted">{r.vehicle_no}</span> : null}</td>
                <td className={td}>{r.result === "flagged" ? <Status tone="bad">{r.note ?? "Flagged"}</Status> : (r.note ?? "")}</td>
                <td className={td}>{r.by?.full_name ?? ""}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
