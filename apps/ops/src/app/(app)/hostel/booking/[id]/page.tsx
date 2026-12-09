/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { hostelScope, HOSTEL_KIND } from "@/lib/hostel/data";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { autoAllot, checkIn, confirmRooms, decideApp, placeApp, removeOption, saveMerit, saveOption, windowStep } from "../actions";
import { APP_STATUS, WINDOW_STATUS, WindowForm, type BookingWindow } from "../parts";

export const metadata = { title: "Hostel booking" };

type Opt = { id: number; hostel_id: number; hostel: string; kind: string; sharing: number; label: string; fee: number; seats: number; taken: number; free_beds: number };
type App = { id: number; student_id: number; name: string; admission_no: string; gender: string | null; class_label: string | null; choices: string[]; roommate: string | null;
  note: string | null; merit: number | null; status: string; rank: number | null; room: string | null; booking_bill_id: number | null; booking_state: string | null; reason: string | null;
  submitted_at: string };
type Bed = { room_id: number; hostel: string; room: string; beds: number; bed_no: number; option_label: string | null };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { submitted: "warn", waitlisted: "warn", allotted: "ok", confirmed: "ok", checked_in: "off", rejected: "bad", withdrawn: "off" };
const FILTERS = [["", "All"], ["submitted", "Applied"], ["allotted", "Room offered"], ["waitlisted", "Waiting list"], ["confirmed", "Allotted"], ["checked_in", "Checked in"], ["rejected", "Rejected"]] as const;

// One booking: room types on offer, the applications and the waiting list. Hostel staff offer rooms (auto or by hand), confirm,
// reject or wait-list with a reason, and check students in. A freed bed goes to the waiting list automatically.
export default async function BookingWindowPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; place?: string; edit?: string }> }) {
  const [{ id: raw }, sp] = await Promise.all([params, searchParams]);
  if (!/^\d+$/.test(raw)) notFound();
  const wid = Number(raw);
  const s = await hostelScope({});
  const { data: ws } = await s.ldb.rpc("ops_hostel_booking_windows");
  const w = ((ws ?? []) as BookingWindow[]).find((x) => x.id === wid);
  if (!w) notFound();
  const status = FILTERS.some(([k]) => k === sp.status) ? sp.status! : "";
  const place = sp.place && /^\d+$/.test(sp.place) ? Number(sp.place) : null;
  const [{ data: op }, { data: ap }, beds, { data: pr }] = await Promise.all([
    s.ldb.rpc("ops_hostel_booking_options", { p_window: wid }),
    s.ldb.rpc("ops_hostel_booking_apps", { p_window: wid, p_status: status || null }),
    place ? s.ldb.rpc("ops_hostel_booking_free_beds", { p_app: place }) : Promise.resolve({ data: [] }),
    w.manage && sp.edit === "1" ? s.ldb.from("programme").select("id, name").order("name").limit(300) : Promise.resolve({ data: [] }),
  ]);
  const options = (op ?? []) as Opt[];
  const apps = (ap ?? []) as App[];
  const free = (beds.data ?? []) as Bed[];
  const canAct = !s.ctx.readOnly;
  const manage = w.manage && canAct;
  const live = w.status === "open" || w.status === "closed";
  const base = `/hostel/booking/${wid}`;
  return (
    <>
      <PageHeader title={w.name} sub={`${WINDOW_STATUS[w.status] ?? w.status}. ${fmtDate(w.opens_at.slice(0, 10))} to ${fmtDate(w.closes_at.slice(0, 10))}${w.check_in ? `; check-in ${fmtDate(w.check_in)}` : ""}. ${w.allot_by === "merit" ? "By merit" : "First come"}${Number(w.booking_fee) ? `; booking fee Rs ${Number(w.booking_fee)}` : ""}.`}>
        <Link href="/hostel/booking" className={btnGhost}>All bookings</Link>
        {manage && <Link href={`${base}?edit=1`} className={btnGhost}>Edit</Link>}
      </PageHeader>
      {manage && (
        <div className="mb-4 flex flex-wrap gap-2">
          {(w.status === "draft" || w.status === "closed") && <ActionForm action={windowStep}><input type="hidden" name="id" value={wid} /><input type="hidden" name="step" value="open" /><Submit className={btnPrimary} pending="Opening">Open to students</Submit></ActionForm>}
          {w.status === "open" && <ActionForm action={windowStep}><input type="hidden" name="id" value={wid} /><input type="hidden" name="step" value="close" /><Submit className={btnGhost} pending="Closing">Close to new applications</Submit></ActionForm>}
          {live && <ActionForm action={windowStep}><input type="hidden" name="id" value={wid} /><input type="hidden" name="step" value="done" /><Submit className={btnGhost} pending="Finishing">Finish (the waiting list is told no room)</Submit></ActionForm>}
          {w.status === "draft" && !apps.length && <ActionForm action={windowStep}><input type="hidden" name="id" value={wid} /><input type="hidden" name="step" value="delete" /><Submit className={btnQuiet} pending="Deleting">Delete draft</Submit></ActionForm>}
        </div>
      )}
      {manage && sp.edit === "1" && <Section title="Edit booking"><WindowForm w={w} programmes={((pr ?? []) as any[]).map((p) => ({ id: Number(p.id), name: String(p.name) }))} /></Section>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Section title="Room types on offer" flush>
            {options.length ? (
              <Table head={[{ label: "Hostel" }, { label: "Room type" }, { label: "Fee", right: true }, { label: "Seats", right: true }, { label: "Given", right: true }, { label: "Free beds", right: true }, { label: "" }]}>
                {options.map((o) => (
                  <tr key={o.id}>
                    <td className={td}>{o.hostel} <span className="text-[12.5px] text-cx-muted">{HOSTEL_KIND[o.kind] ?? o.kind}</span></td>
                    <td className={td}>{o.label} <span className="text-[12.5px] text-cx-muted">{o.sharing} a room</span></td>
                    <td className={`${td} text-right tabular-nums`}>Rs {Number(o.fee).toLocaleString("en-IN")}</td>
                    <td className={`${td} text-right tabular-nums`}>{o.seats}</td>
                    <td className={`${td} text-right tabular-nums`}>{o.taken}</td>
                    <td className={`${td} text-right tabular-nums`}>{o.free_beds}</td>
                    <td className={`${td} text-right`}>{manage && <ActionForm action={removeOption}><input type="hidden" name="id" value={o.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No room types yet.</Empty>}
          </Section>

          <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
            {FILTERS.map(([k, l]) => <Link key={k} href={`${base}${k ? `?status=${k}` : ""}`} className={`rounded-md px-2.5 py-1 ${status === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>)}
          </div>
          <Section flush>
            {apps.length ? (
              <Table head={[{ label: "Student" }, { label: "Choices" }, { label: "Status" }, { label: "" }]}>
                {apps.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className={td}>
                      <span className="font-medium text-cx-text">{a.name}</span>
                      <span className="block text-[12.5px] text-cx-muted">{a.admission_no}{a.class_label ? ` · ${a.class_label}` : ""}{a.gender ? ` · ${a.gender}` : ""}</span>
                      {a.roommate && <span className="block text-[12.5px] text-cx-text-2">Roommate: {a.roommate}</span>}
                      {a.note && <span className="block text-[12.5px] text-cx-text-2">{a.note}</span>}
                    </td>
                    <td className={td}><ol className="list-decimal pl-4 text-[13px]">{a.choices.map((c, i) => <li key={i}>{c}</li>)}</ol>
                      {w.allot_by === "merit" && <span className="text-[12.5px] text-cx-muted">Merit {a.merit ?? "not given"}</span>}</td>
                    <td className={td}>
                      <Status tone={TONE[a.status] ?? "off"}>{APP_STATUS[a.status] ?? a.status}{a.rank ? ` #${a.rank}` : ""}</Status>
                      {a.room && <span className="block text-[12.5px] text-cx-text-2">{a.room}</span>}
                      {a.booking_bill_id && <span className="block text-[12.5px] text-cx-muted">Booking fee {a.booking_state === "paid" ? "paid" : "not paid"}</span>}
                      {a.reason && <span className="block text-[12.5px] text-cx-muted">{a.reason}</span>}
                    </td>
                    <td className={`${td} text-right`}>
                      {canAct && live && (
                        <div className="flex flex-col items-end gap-1.5">
                          {a.status === "allotted" && <ActionForm action={confirmRooms}><input type="hidden" name="window" value={wid} /><input type="hidden" name="app" value={a.id} /><Submit className={btnGhost} pending="Confirming">Confirm</Submit></ActionForm>}
                          {a.status === "confirmed" && <ActionForm action={checkIn}><input type="hidden" name="app" value={a.id} /><Submit className={btnGhost} pending="Saving">Check in</Submit></ActionForm>}
                          {["submitted", "waitlisted", "allotted"].includes(a.status) && <Link href={`${base}?${status ? `status=${status}&` : ""}place=${a.id}`} className="text-[13px] text-cx-link hover:underline">{a.status === "allotted" ? "Change room" : "Give a room"}</Link>}
                          {["submitted", "waitlisted", "allotted"].includes(a.status) && (
                            <details className="text-left"><summary className="cursor-pointer text-[13px] text-cx-muted">Reject or wait-list</summary>
                              <ActionForm action={decideApp} className="mt-2 w-56 space-y-2">
                                <input type="hidden" name="app" value={a.id} />
                                <label className={labelCls} htmlFor={`r-${a.id}`}>Reason the student sees<Req /></label>
                                <input id={`r-${a.id}`} name="reason" required minLength={3} maxLength={200} className={inputCls} />
                                <select name="step" aria-label="What to do" className={inputCls} defaultValue="reject">
                                  <option value="reject">Reject</option>{a.status !== "waitlisted" && <option value="waitlist">Waiting list</option>}</select>
                                <Submit className={`${btnGhost} w-full`} pending="Saving">Save</Submit>
                              </ActionForm>
                            </details>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No applications{status ? " here" : " yet"}.</Empty>}
          </Section>
        </div>

        <div className="space-y-4">
          {place && canAct && (
            <Section title="Give a room" desc={`For ${apps.find((a) => a.id === place)?.name ?? "the student"}. Free beds from the check-in day in the hostels on offer.`}>
              {free.length ? (
                <ActionForm action={placeApp} className="space-y-2.5">
                  <input type="hidden" name="app" value={place} />
                  <label className={labelCls} htmlFor="pl-b">Bed<Req /></label>
                  <select id="pl-b" name="bed" required className={inputCls}>{free.map((b) => <option key={`${b.room_id}:${b.bed_no}`} value={`${b.room_id}:${b.bed_no}`}>{b.hostel} {b.room}, bed {b.bed_no} ({b.beds} a room{b.option_label ? `, ${b.option_label}` : ""})</option>)}</select>
                  <Submit className={`${btnPrimary} w-full`} pending="Saving">Offer this bed</Submit>
                </ActionForm>
              ) : <p className="text-[13px] text-cx-muted">No free bed in the hostels on offer.</p>}
            </Section>
          )}
          {canAct && live && (
            <Section title="Allot" desc="Waiting list first, then new applications in order: choices, then merit or first come; roommates together; gender rules kept.">
              <div className="space-y-2">
                <ActionForm action={autoAllot}><input type="hidden" name="window" value={wid} /><Submit className={`${btnPrimary} w-full`} pending="Allotting">Offer rooms automatically</Submit></ActionForm>
                <ActionForm action={confirmRooms}><input type="hidden" name="window" value={wid} /><Submit className={`${btnGhost} w-full`} pending="Confirming">Confirm all offered rooms</Submit></ActionForm>
                <p className="text-[12.5px] text-cx-muted">Confirming books the bed from the check-in day, bills the hostel fee and tells the student. Vacating and room swaps are in Rooms and Complaints; a freed bed goes to the waiting list.</p>
              </div>
            </Section>
          )}
          {canAct && live && w.allot_by === "merit" && apps.some((a) => ["submitted", "waitlisted"].includes(a.status)) && (
            <Section title="Merit scores" desc="Higher first. Save before allotting.">
              <ActionForm action={saveMerit} className="space-y-1.5">
                <input type="hidden" name="window" value={wid} />
                {apps.filter((a) => ["submitted", "waitlisted"].includes(a.status)).slice(0, 300).map((a) => (
                  <label key={a.id} className="flex items-center justify-between gap-2 text-[13px]"><span className="truncate">{a.name}</span>
                    <input name={`merit_${a.student_id}`} type="number" min={0} step="0.01" defaultValue={a.merit ?? ""} aria-label={`${a.name} merit`} className={`${inputBase} w-24`} /></label>
                ))}
                <Submit className={`${btnGhost} w-full`} pending="Saving">Save scores</Submit>
              </ActionForm>
            </Section>
          )}
          {manage && w.status !== "done" && (
            <Section title="Add a room type" desc="Rooms of this many beds in the hostel are offered.">
              <ActionForm action={saveOption} className="space-y-2.5" reset>
                <input type="hidden" name="window" value={wid} />
                <div><label className={labelCls} htmlFor="o-h">Hostel<Req /></label>
                  <select id="o-h" name="hostel" required className={inputCls}>{s.hostels.map((h) => <option key={h.hostel_id} value={h.hostel_id}>{h.name} ({HOSTEL_KIND[h.kind] ?? h.kind})</option>)}</select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className={labelCls} htmlFor="o-s">Beds a room<Req /></label><input id="o-s" name="sharing" type="number" required min={1} max={20} defaultValue={2} className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="o-n">Seats<Req /></label><input id="o-n" name="seats" type="number" required min={1} className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="o-l">Name<Req /></label><input id="o-l" name="label" required minLength={2} maxLength={60} placeholder="Two sharing, AC" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="o-f">Hostel fee (Rs)</label><input id="o-f" name="fee" type="number" min={0} defaultValue={0} className={inputCls} />
                  <p className="mt-1 text-[12px] text-cx-muted">Billed on confirmation. Leave 0 if you bill monthly hostel rent in Fees.</p></div>
                <Submit className={`${btnGhost} w-full`} pending="Saving">Add room type</Submit>
              </ActionForm>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}
