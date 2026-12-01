import { hostelScope, fmtWhen, CHECKIN_KIND } from "@/lib/hostel/data";
import { addDays, fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { checkin } from "../actions";
import { HostelFrame, Hidden, NoHostel } from "../parts";

export const metadata = { title: "Hostel desk" };

type Log = { id: number; at: string; kind: string; student_id: number | null; student_name: string | null; room: string | null; visitor_name: string | null;
  visitor_relation: string | null; visitor_phone: string | null; note: string | null; pass_id: number | null; by_name: string | null };
type Resident = { student_id: number; student_name: string; room: string };

// The hostel desk: residents going out and coming in (an approved pass is marked out / back on the scan), and the visitor book.
export default async function Desk({ searchParams }: { searchParams: Promise<{ h?: string; b?: string; day?: string }> }) {
  const sp = await searchParams;
  const s = await hostelScope(sp);
  if (!s.hostel) return <><PageHeader title="Desk" /><NoHostel /></>;
  const today = todayIST();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today && sp.day >= addDays(today, -90) ? sp.day : today;
  const [{ data }, { data: res }] = await Promise.all([
    s.ldb.rpc("ops_hostel_checkins", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_day: day }),
    s.canAct ? s.ldb.rpc("ops_hostel_roll_sheet", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_day: today }) : Promise.resolve({ data: [] }),
  ]);
  const log = (data ?? []) as Log[];
  const residents = (res ?? []) as Resident[];
  return (
    <>
      <PageHeader title="Desk" sub={`${fmtShort(day)}: ${log.length} entries.`}>
        <form action="/hostel/desk" className="flex items-center gap-2">
          <Hidden name="h" value={s.hostel.hostel_id} /><Hidden name="b" value={s.block} />
          <input type="date" name="day" defaultValue={day} max={today} aria-label="Day" className={`${inputBase} w-40`} /><button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      <HostelFrame s={s} at="/desk" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {log.length ? (
            <Table head={[{ label: "Time" }, { label: "" }, { label: "Who" }, { label: "Note" }, { label: "By" }]}>
              {log.map((l) => (
                <tr key={l.id}>
                  <td className={`${td} whitespace-nowrap`}>{fmtWhen(l.at)}</td>
                  <td className={td}>{CHECKIN_KIND[l.kind] ?? l.kind}</td>
                  <td className={td}>{l.kind.startsWith("visitor") ? <>{l.visitor_name}{l.visitor_relation ? ` (${l.visitor_relation})` : ""}{l.student_name ? <span className="block text-[12.5px] text-cx-muted">to see {l.student_name}</span> : null}</> : <>{l.student_name}<span className="block text-[12.5px] text-cx-muted">{l.room}</span></>}</td>
                  <td className={td}>{l.pass_id ? "On a pass. " : ""}{l.note}{l.visitor_phone ? <span className="block text-[12.5px] text-cx-muted">{l.visitor_phone}</span> : null}</td>
                  <td className={`${td} text-[12.5px]`}>{l.by_name}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Nothing written down on this day.</Empty>}
        </Section>
        {s.canAct && day === today && (
          <div className="space-y-4">
            <Section title="Resident in or out" desc="Scan the ID card, or type the admission number.">
              <ActionForm action={checkin} className="space-y-3" reset>
                <Hidden name="hostel" value={s.hostel.hostel_id} />
                <input name="code" autoFocus autoComplete="off" placeholder="ID card or admission no." aria-label="ID card or admission number" className={inputCls} />
                <div><label className={labelCls} htmlFor="note">Note (optional)</label><input id="note" name="note" maxLength={200} className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <button name="kind" value="out" className={btnGhost}>Going out</button>
                  <button name="kind" value="in" className={btnPrimary}>Coming in</button>
                </div>
              </ActionForm>
            </Section>
            <Section title="Visitor">
              <ActionForm action={checkin} className="space-y-3" reset>
                <Hidden name="hostel" value={s.hostel.hostel_id} />
                <div><label className={labelCls} htmlFor="visitor">Visitor&apos;s name</label><input id="visitor" name="visitor" maxLength={80} required className={inputCls} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className={labelCls} htmlFor="relation">Relation</label><input id="relation" name="relation" maxLength={40} className={inputCls} placeholder="Father" /></div>
                  <div><label className={labelCls} htmlFor="phone">Phone</label><input id="phone" name="phone" maxLength={16} className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="vstudent">To see</label>
                  <select id="vstudent" name="student" className={inputCls} defaultValue=""><option value="">No one in particular</option>{residents.map((r) => <option key={r.student_id} value={r.student_id}>{r.student_name} · {r.room}</option>)}</select></div>
                <div className="grid grid-cols-2 gap-2">
                  <button name="kind" value="visitor_in" className={btnPrimary}>Visitor in</button>
                  <button name="kind" value="visitor_out" className={btnGhost}>Visitor out</button>
                </div>
              </ActionForm>
            </Section>
          </div>
        )}
      </div>
    </>
  );
}
