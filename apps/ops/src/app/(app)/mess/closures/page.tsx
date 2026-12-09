import { messScope, MEALS, mealsText } from "@/lib/mess/data";
import { getHostels } from "@/lib/hostel/data";
import { seesArea } from "@/lib/context";
import { fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addClosure, removeClosure } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Mess closures" };

type Row = { id: number; hostel: string | null; from_date: string; to_date: string; meals: number; reason: string; by_name: string | null };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// Mess holidays and closed meals. Planned meals in a closure are skipped for everyone (or one hostel's residents): their coupons are
// void, head counts and the caterer statement leave them out, per-meal bills do not charge them, and students see the reason.
export default async function Closures({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Closures" /><NoMess /></>;
  const [{ data }, hostels] = await Promise.all([
    s.ldb.rpc("ops_mess_closures", { p_mess: s.mess.unit_id }),
    seesArea(s.ctx, "hostel") ? getHostels(s.ctx) : Promise.resolve([]),
  ]);
  const rows = (data ?? []) as Row[];
  const today = todayIST();
  const hostelList = hostels.map((h) => ({ id: h.hostel_id, name: h.name }));
  if (s.mess.hostel_id && !hostelList.some((h) => h.id === s.mess!.hostel_id)) hostelList.push({ id: s.mess.hostel_id, name: s.mess.hostel_name ?? "This mess's hostel" });
  return (
    <>
      <PageHeader title="Closures" sub="Holidays and closed meals, with the reason students see." />
      <MessFrame s={s} at="/closures" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Days" }, { label: "Meals" }, { label: "Who" }, { label: "Reason" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{fmtShort(r.from_date)}{r.to_date !== r.from_date ? ` to ${fmtShort(r.to_date)}` : ""}</td>
                  <td className={td}>{mealsText(r.meals)}</td>
                  <td className={td}>{r.hostel ? `${r.hostel} residents` : "Everyone"}</td>
                  <td className={td}>{r.reason}<span className="block text-[12.5px] text-cx-muted">{r.by_name ?? ""}</span></td>
                  <td className={`${td} text-right`}>
                    {s.isHead && r.to_date >= today && (
                      <ActionForm action={removeClosure}><Hidden name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Open again</Submit></ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No closures.</Empty>}
        </Section>
        {s.isHead ? (
          <Section title="Close the mess" desc="Mess head or office. Students on a monthly rate get whole closed days off if the mess setting says so (Coupons, Counter).">
            <ActionForm action={addClosure} className="space-y-2.5" reset>
              <Hidden name="mess" value={s.mess.unit_id} />
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls} htmlFor="kf">From<Req /></label><input id="kf" name="from" type="date" required min={today} defaultValue={today} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="kt">To<Req /></label><input id="kt" name="to" type="date" required min={today} defaultValue={today} className={inputCls} /></div>
              </div>
              <fieldset><legend className={labelCls}>Meals closed<Req /></legend>
                <div className="flex flex-wrap gap-3 text-[13px]">{MEALS.map(([k, l, b]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="meals" value={b} defaultChecked />{l}</label>)}</div></fieldset>
              {hostelList.length > 0 && <div><label className={labelCls} htmlFor="kh">For</label>
                <select id="kh" name="hostel" className={inputCls} defaultValue=""><option value="">Everyone at this mess</option>{hostelList.map((h) => <option key={h.id} value={h.id}>{h.name} residents only</option>)}</select></div>}
              <div><label className={labelCls} htmlFor="kr">Reason students see<Req /></label><input id="kr" name="reason" required minLength={3} maxLength={200} placeholder="Diwali holiday" className={inputCls} /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Close the mess</Submit>
            </ActionForm>
          </Section>
        ) : <Section><p className="text-[13px] text-cx-text-2">The mess head or the office closes the mess.</p></Section>}
      </div>
    </>
  );
}
