import { hostelScope } from "@/lib/hostel/data";
import { addDays, fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Empty, inputBase, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { TickBar } from "@/components/tick-bar";
import { markRoll } from "../actions";
import { HostelFrame, Hidden, NoHostel } from "../parts";

export const metadata = { title: "Roll call" };

type Row = { student_id: number; student_name: string; room: string; status: string | null; on_pass: boolean };

// Nightly roll for the hostel or one block: everyone is present unless ticked absent; those away on a pass are filled in.
export default async function Roll({ searchParams }: { searchParams: Promise<{ h?: string; b?: string; day?: string }> }) {
  const sp = await searchParams;
  const s = await hostelScope(sp);
  if (!s.hostel) return <><PageHeader title="Roll call" /><NoHostel /></>;
  const today = todayIST();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today && sp.day >= addDays(today, -30) ? sp.day : today;
  const { data } = await s.ldb.rpc("ops_hostel_roll_sheet", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_day: day });
  const rows = (data ?? []) as Row[];
  const taken = rows.some((r) => r.status);
  const editable = s.canAct && day >= addDays(today, -3);
  const counts = { present: rows.filter((r) => r.status === "present").length, absent: rows.filter((r) => r.status === "absent").length, pass: rows.filter((r) => r.on_pass).length };
  return (
    <>
      <PageHeader title="Roll call" sub={`${fmtShort(day)}: ${rows.length} residents${taken ? `, ${counts.present} present, ${counts.absent} absent` : ", not taken yet"}, ${counts.pass} away on a pass. Families of the absent are told.`}>
        <form action="/hostel/roll" className="flex items-center gap-2">
          <Hidden name="h" value={s.hostel.hostel_id} /><Hidden name="b" value={s.block} />
          <input type="date" name="day" defaultValue={day} max={today} aria-label="Day" className={`${inputBase} w-40`} />
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      <HostelFrame s={s} at="/roll" />
      <div className="rounded-[10px] border border-cx-line bg-cx-card">
        {rows.length ? (
          <ActionForm action={markRoll}>
            <Hidden name="hostel" value={s.hostel.hostel_id} /><Hidden name="block" value={s.block} /><Hidden name="day" value={day} />
            <ul className="divide-y divide-cx-line">
              {rows.map((r) => (
                <li key={r.student_id}>
                  {/* the whole row is the tap target for the absent tick (phones) */}
                  {editable && !r.on_pass ? (
                    <label className="flex cursor-pointer items-center gap-3 px-5 py-2.5 text-[13.5px] hover:bg-cx-raised has-[:checked]:bg-cx-raised">
                      <span className="w-28 shrink-0 text-cx-muted">{r.room}</span>
                      <span className="min-w-0 flex-1 truncate text-cx-text">{r.student_name}</span>
                      <span className="flex items-center gap-1.5 text-[13px] text-cx-text-2">
                        <input type="checkbox" name="absent" value={r.student_id} defaultChecked={r.status === "absent"} className="h-4 w-4" /> Absent
                      </span>
                    </label>
                  ) : (
                    <div className="flex items-center gap-3 px-5 py-2 text-[13.5px]">
                      <span className="w-28 shrink-0 text-cx-muted">{r.room}</span>
                      <span className="min-w-0 flex-1 truncate text-cx-text">{r.student_name}</span>
                      {r.on_pass ? <Status tone="off">On a pass</Status> : r.status ? <Status tone={r.status === "absent" ? "bad" : "ok"}>{r.status === "absent" ? "Absent" : r.status === "on_pass" ? "On a pass" : "Present"}</Status> : <span className="text-cx-faint">Not taken</span>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {editable && (
              <TickBar name="absent" none="Untick all" total={rows.length - counts.pass} text="{rest} present, {n} absent">
                <Submit className={btnPrimary} pending="Saving">{taken ? "Save the roll again" : "Save the roll"}</Submit>
              </TickBar>
            )}
          </ActionForm>
        ) : <Empty>No residents{s.block ? " in this block" : ""} on this day.</Empty>}
      </div>
    </>
  );
}
