/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { messScope, MEALS, MEAL_LABEL, mealsText } from "@/lib/mess/data";
import { getHostels } from "@/lib/hostel/data";
import { seesArea } from "@/lib/context";
import { addDays, fmtShort, fmtTime, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelCoupon, couponSettings, guestCoupon, makeCoupons, shareCoupons, unshareCoupons } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Meal coupons" };

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
type Coupon = { id: number; student_id: number | null; name: string; admission_no: string | null; room: string | null; on_date: string; meals: number;
  used_mask: number; void_mask: number; status: string; state: string; guest_name: string | null; guests: number | null; used_at: string | null; cancel_reason: string | null };
type Log = { at: string; action: string; name: string | null; on_date: string | null; meals: number | null; reason: string | null; by_name: string | null };
const STATE: Record<string, [string, "ok" | "warn" | "bad" | "off"]> = {
  open: ["Valid today", "ok"], locked: ["Opens at 12 AM", "off"], used: ["Used", "off"], void: ["Void (skipped or closed)", "warn"],
  expired: ["Expired", "off"], cancelled: ["Cancelled", "bad"],
};
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const DEFAULT_WINDOWS: Record<string, [string, string]> = { breakfast: ["07:00", "10:00"], lunch: ["12:00", "15:00"], snacks: ["16:30", "18:30"], dinner: ["19:30", "22:30"] };

// Meal coupons: make them for a range of days, see the day's coupons, cancel and reissue lost ones, share a student's coupons by link,
// print sheets, issue paid guest coupons. The mess head sets what the counter takes and the meal times.
export default async function Coupons({ searchParams }: { searchParams: Promise<{ m?: string; day?: string; q?: string; hostel?: string; shared?: string; who?: string; sid?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Coupons" /><NoMess /></>;
  const today = todayIST();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const hostel = sp.hostel && /^\d+$/.test(sp.hostel) ? Number(sp.hostel) : null;
  const [{ data }, { data: st }, { data: lg }, { data: mem }, hostels] = await Promise.all([
    s.canAct ? s.ldb.rpc("ops_mess_coupons", { p_mess: s.mess.unit_id, p_from: day, p_to: day, p_hostel: hostel, p_q: q || null }) : Promise.resolve({ data: [] }),
    s.ldb.rpc("ops_mess_settings", { p_mess: s.mess.unit_id }),
    s.ldb.rpc("ops_mess_coupon_log", { p_mess: s.mess.unit_id }),
    s.canAct ? s.ldb.rpc("ops_mess_members", { p_mess: s.mess.unit_id, p_all: false }) : Promise.resolve({ data: [] }),
    seesArea(s.ctx, "hostel") ? getHostels(s.ctx) : Promise.resolve([]),
  ]);
  const rows = (data ?? []) as Coupon[];
  const set = (st ?? {}) as any;
  const windows = (set.windows ?? DEFAULT_WINDOWS) as Record<string, [string, string]>;
  const logs = (lg ?? []) as Log[];
  const members = ((mem ?? []) as any[]).map((m) => ({ id: Number(m.student_id), name: String(m.name) }));
  const hostelList = hostels.map((h) => ({ id: h.hostel_id, name: h.name }));
  if (s.mess.hostel_id && !hostelList.some((h) => h.id === s.mess!.hostel_id)) hostelList.push({ id: s.mess.hostel_id, name: s.mess.hostel_name ?? "This mess's hostel" });
  const qs = (o: { day?: string }) => `/mess/coupons${s.qs}&day=${o.day ?? day}${hostel ? `&hostel=${hostel}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const count = (k: string) => rows.filter((r) => r.state === k).length;
  const shareUrl = sp.shared && /^[a-f0-9]{48}$/.test(sp.shared) ? `https://${s.ctx.school.slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/verify/meal/${sp.shared}` : null;
  const printBase = `/print/mess-coupons?m=${s.mess.unit_id}&from=${day}&to=${day}${hostel ? `&hostel=${hostel}` : ""}`;
  return (
    <>
      <PageHeader title="Coupons" sub={`${fmtShort(day)}: ${rows.length} coupons, ${count("open")} valid, ${count("used")} used, ${count("void")} void.`}>
        <Link href={qs({ day: addDays(day, -1) })} className={btnGhost}>Day before</Link>
        {day !== today && <Link href={qs({ day: today })} className={btnGhost}>Today</Link>}
        <Link href={qs({ day: addDays(day, 1) })} className={btnGhost}>Next day</Link>
      </PageHeader>
      <MessFrame s={s} at="/coupons" />
      {shareUrl && (
        <div className="mb-4 rounded-[10px] border border-cx-line bg-cx-card px-5 py-3 text-[13.5px]">
          <p className="font-medium text-cx-text">Share link{sp.who ? ` for ${sp.who}` : ""}</p>
          <p className="mt-1 break-all text-cx-text-2">{shareUrl}</p>
          <p className="mt-1 text-[12.5px] text-cx-muted">Anyone with this link sees the student&apos;s coupons; each day&apos;s QR shows from 12 AM that day. Send it to the student only. Making a new link stops the old one.</p>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <form className="flex flex-wrap items-center gap-2" action="/mess/coupons">
            <input type="hidden" name="m" value={s.mess.unit_id} /><input type="hidden" name="day" value={day} />
            <input name="q" defaultValue={q} placeholder="Name or admission number" aria-label="Find a student" className={`${inputBase} w-64 max-w-full`} />
            {hostelList.length > 0 && <select name="hostel" defaultValue={hostel ?? ""} aria-label="Hostel" className={inputBase}><option value="">All hostels</option>{hostelList.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>}
            <button className={btnGhost}>Show</button>
            <a href={`${printBase}&layout=cut`} target="_blank" rel="noopener noreferrer" className={btnGhost}>Print cut-outs</a>
            <a href={`${printBase}&layout=day`} target="_blank" rel="noopener noreferrer" className={btnGhost}>Print day sheet</a>
          </form>
          <Section flush>
            {rows.length ? (
              <Table head={[{ label: "Student or guest" }, { label: "Meals" }, { label: "State" }, { label: "" }]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>
                      <span className="font-medium text-cx-text">{r.name}</span>
                      <span className="block text-[12.5px] text-cx-muted">{r.student_id ? `${r.admission_no ?? ""}${r.room ? ` · ${r.room}` : ""}` : `Guest${r.guests && r.guests > 1 ? ` (${r.guests})` : ""}`}</span>
                    </td>
                    <td className={td}>{mealsText(r.meals)}{r.used_mask ? <span className="block text-[12.5px] text-cx-muted">Used: {mealsText(r.used_mask).toLowerCase()}{r.used_at ? ` (${fmtTime(r.used_at)})` : ""}</span> : null}</td>
                    <td className={td}><Status tone={(STATE[r.state] ?? ["", "off"])[1]}>{(STATE[r.state] ?? [r.state])[0]}</Status>{r.cancel_reason ? <span className="block text-[12.5px] text-cx-muted">{r.cancel_reason}</span> : null}</td>
                    <td className={`${td} text-right`}>
                      {s.canAct && r.status === "issued" && ["open", "locked"].includes(r.state) && (
                        <details className="inline-block text-left">
                          <summary className="cursor-pointer text-[13px] text-cx-link">Lost or wrong</summary>
                          <ActionForm action={cancelCoupon} className="mt-2 w-60 space-y-2">
                            <Hidden name="id" value={r.id} />
                            <label className={labelCls} htmlFor={`why-${r.id}`}>Reason<Req /></label>
                            <input id={`why-${r.id}`} name="reason" required minLength={3} maxLength={200} placeholder="Lost" className={inputCls} />
                            <select name="reissue" aria-label="New coupon" className={inputCls} defaultValue="yes"><option value="yes">Cancel and give a new one</option><option value="no">Cancel only</option></select>
                            <Submit className={`${btnGhost} w-full`} pending="Saving">Cancel coupon</Submit>
                          </ActionForm>
                        </details>
                      )}
                      {s.canAct && r.student_id && (
                        <span className="ml-3 inline-flex gap-2">
                          <a href={`/print/mess-coupons?m=${s.mess!.unit_id}&student=${r.student_id}&from=${day}&to=${addDays(day, 6)}&layout=cut`} target="_blank" rel="noopener noreferrer" className={btnQuiet}>Print week</a>
                          <ActionForm action={shareCoupons}>
                            <Hidden name="mess" value={s.mess!.unit_id} /><Hidden name="student" value={r.student_id} /><Hidden name="day" value={day} /><Hidden name="who" value={r.name} />
                            <Submit className={btnQuiet} pending="Making">Share link</Submit>
                          </ActionForm>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>{s.canAct ? "No coupons for this day. Make them on the right." : "Only the mess staff see coupons."}</Empty>}
          </Section>
          <Section title="Cancelled and reissued" desc="Every cancel, reissue and share link, newest first.">
            {logs.length ? (
              <ul className="space-y-1.5 text-[13px]">
                {logs.slice(0, 50).map((l, i) => (
                  <li key={i} className="text-cx-text-2">
                    <span className="text-cx-text">{l.name ?? "Student"}</span>: {{ cancelled: "cancelled", reissued: "cancelled and reissued", shared: "share link made", share_revoked: "share link stopped" }[l.action] ?? l.action}
                    {l.on_date ? ` (${fmtShort(l.on_date)}${l.meals ? `, ${mealsText(l.meals).toLowerCase()}` : ""})` : ""}{l.reason ? `: ${l.reason}` : ""}
                    <span className="text-cx-muted"> · {l.by_name ?? ""} {fmtTime(l.at)} {fmtShort(l.at.slice(0, 10))}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-cx-muted">Nothing yet.</p>}
          </Section>
        </div>

        <div className="order-first space-y-4 lg:order-none">
          {s.canAct && (
            <Section title="Make coupons" desc="For everyone on the plan. Days that already have coupons are left alone; skipped and closed meals come out void.">
              <ActionForm action={makeCoupons} className="space-y-2.5">
                <Hidden name="mess" value={s.mess.unit_id} />
                <div className="grid grid-cols-2 gap-2">
                  <div><label className={labelCls} htmlFor="cf">From<Req /></label><input id="cf" name="from" type="date" required min={today} defaultValue={day >= today ? day : today} className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="ct">To<Req /></label><input id="ct" name="to" type="date" required min={today} defaultValue={addDays(day >= today ? day : today, 6)} className={inputCls} /></div>
                </div>
                {hostelList.length > 0 && <div><label className={labelCls} htmlFor="ch">Residents of</label>
                  <select id="ch" name="hostel" className={inputCls} defaultValue=""><option value="">Everyone on the plan</option>{hostelList.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>}
                <div><label className={labelCls} htmlFor="cp">One coupon for<Req /></label>
                  <select id="cp" name="per" className={inputCls} defaultValue="meal"><option value="meal">Each meal</option><option value="day">Each day (all the plan&apos;s meals)</option></select></div>
                <Submit className={`${btnPrimary} w-full`} pending="Making">Make coupons</Submit>
              </ActionForm>
            </Section>
          )}
          {s.canAct && (
            <Section title="Guest coupon" desc="A paid coupon for one meal, printed at once.">
              <ActionForm action={guestCoupon} className="space-y-2.5">
                <Hidden name="mess" value={s.mess.unit_id} />
                <div className="grid grid-cols-2 gap-2">
                  <div><label className={labelCls} htmlFor="gd">Day<Req /></label><input id="gd" name="day" type="date" required min={today} max={addDays(today, 7)} defaultValue={today} className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="gm">Meal<Req /></label><select id="gm" name="meal" required className={inputCls} defaultValue="lunch">{MEALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                </div>
                <div className="grid grid-cols-[1fr_72px] gap-2">
                  <div><label className={labelCls} htmlFor="gn">Guest<Req /></label><input id="gn" name="name" required minLength={2} maxLength={80} className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="gc">How many</label><input id="gc" name="guests" type="number" min={1} max={50} defaultValue={1} className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="gp">Paid by<Req /></label>
                  <select id="gp" name="pay" required className={inputCls} defaultValue="cash">
                    <option value="cash">Paid in cash now</option><option value="mess_bill">Student&apos;s mess bill (this month)</option><option value="fee">Student&apos;s fees (billed now)</option><option value="free">Free (official guest)</option>
                  </select></div>
                <div><label className={labelCls} htmlFor="gs">Student (when billed)</label>
                  <select id="gs" name="student" className={inputCls} defaultValue=""><option value="">None</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
                <p className="text-[12.5px] text-cx-muted">Guest rate: Rs {Number(set.guest_rate ?? 0)} a meal.</p>
                <Submit className={`${btnGhost} w-full`} pending="Issuing">Issue and print</Submit>
              </ActionForm>
            </Section>
          )}
          {s.canAct && sp.shared && sp.sid && /^\d+$/.test(sp.sid) && (
            <Section title="Stop the link" desc="The link stops working at once.">
              <ActionForm action={unshareCoupons}>
                <Hidden name="mess" value={s.mess.unit_id} /><Hidden name="student" value={sp.sid} />
                <Submit className={`${btnGhost} w-full`} pending="Stopping">Stop {sp.who ? `${sp.who}'s` : "the"} link</Submit>
              </ActionForm>
            </Section>
          )}
          <Section title="Counter" desc={s.isHead ? "What the counter takes, and when each meal's coupon is good." : "Set by the mess head."}>
            {s.isHead ? (
              <ActionForm action={couponSettings} className="space-y-2.5">
                <Hidden name="mess" value={s.mess.unit_id} />
                <div><label className={labelCls} htmlFor="sa">The counter takes<Req /></label>
                  <select id="sa" name="scan_accepts" required className={inputCls} defaultValue={set.scan_accepts ?? "either"}>
                    <option value="either">ID card or coupon</option><option value="coupon">Coupons only</option><option value="id_card">ID cards only</option>
                  </select></div>
                {MEALS.map(([k, l]) => (
                  <div key={k} className="grid grid-cols-[80px_1fr_1fr] items-center gap-2 text-[13px]">
                    <span className="text-cx-text-2">{l}<Req /></span>
                    <input name={`${k}_from`} type="time" required defaultValue={windows[k]?.[0] ?? DEFAULT_WINDOWS[k][0]} aria-label={`${l} from`} className={inputCls} />
                    <input name={`${k}_to`} type="time" required defaultValue={windows[k]?.[1] ?? DEFAULT_WINDOWS[k][1]} aria-label={`${l} to`} className={inputCls} />
                  </div>
                ))}
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="join_requests" defaultChecked={!!set.join_requests} />Students may ask to join this mess</label>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="closure_rebate" defaultChecked={set.closure_rebate !== false} />Monthly rate: take off whole days the mess is closed</label>
                <Submit className={`${btnPrimary} w-full`} pending="Saving">Save</Submit>
              </ActionForm>
            ) : (
              <p className="text-[13px] text-cx-text-2">Takes {{ either: "ID cards or coupons", coupon: "coupons only", id_card: "ID cards only" }[String(set.scan_accepts ?? "either")]}.
                {" "}{MEALS.map(([k]) => `${MEAL_LABEL[k]} ${windows[k]?.[0] ?? ""}-${windows[k]?.[1] ?? ""}`).join(", ")}.</p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
