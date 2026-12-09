import Link from "next/link";
import { hostelScope, fmtWhen, COMPLAINT_CATEGORIES, COMPLAINT_KIND, COMPLAINT_STATUS } from "@/lib/hostel/data";
import { todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { complaintStep, raiseComplaint } from "../actions";
import { HostelFrame, Hidden, NoHostel } from "../parts";

export const metadata = { title: "Hostel complaints" };

type C = { id: number; kind: string; category: string; title: string; detail: string | null; status: string; student_id: number | null; student_name: string | null;
  room: string | null; assigned_staff_id: number | null; assigned_name: string | null; resolution: string | null; raised_by_family: boolean;
  created_at: string; resolved_at: string | null; can_act: boolean };
type Resident = { student_id: number; student_name: string; room: string };

const STATUS_VIEWS = [["open", "Open"], ["done", "Resolved"], ["all", "All"]] as const;
const KIND_VIEWS = [["", "All kinds"], ["complaint", "Complaints"], ["room_change", "Room changes"], ["discipline", "Discipline notes"]] as const;
const cat = (k: string) => COMPLAINT_CATEGORIES.find(([v]) => v === k)?.[1] ?? k;

// Complaints (from residents and families in CampusTwin, or written by staff), room-change requests and discipline notes
// (staff only; families never see them).
export default async function Complaints({ searchParams }: { searchParams: Promise<{ h?: string; b?: string; st?: string; k?: string }> }) {
  const sp = await searchParams;
  const s = await hostelScope(sp);
  if (!s.hostel) return <><PageHeader title="Complaints" /><NoHostel /></>;
  const st = STATUS_VIEWS.some(([k]) => k === sp.st) ? sp.st! : "open";
  const kind = KIND_VIEWS.some(([k]) => k && k === sp.k) ? sp.k! : "";
  const [{ data }, { data: res }, { data: staff }] = await Promise.all([
    s.ldb.rpc("ops_hostel_complaints", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_status: st, p_kind: kind || null }),
    s.canAct ? s.ldb.rpc("ops_hostel_roll_sheet", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_day: todayIST() }) : Promise.resolve({ data: [] }),
    s.canAct ? s.ldb.rpc("ops_staff_options") : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as C[];
  const residents = (res ?? []) as Resident[];
  const people = ((staff ?? []) as { id: number; full_name: string }[]);
  const link = (o: { st?: string; k?: string }) => `/hostel/complaints${s.qs}&st=${o.st ?? st}${(o.k ?? kind) ? `&k=${o.k ?? kind}` : ""}`;
  return (
    <>
      <PageHeader title="Complaints" sub="Room and facility problems, room-change requests and discipline notes. The family is told when their complaint is resolved." />
      <HostelFrame s={s} at="/complaints" />
      <div className="mb-3 flex flex-wrap gap-1.5 text-[13px]">
        {STATUS_VIEWS.map(([k, l]) => <Link key={k} href={link({ st: k })} className={`rounded-md px-2.5 py-1 ${st === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>)}
        <span className="mx-1 text-cx-faint">|</span>
        {KIND_VIEWS.map(([k, l]) => <Link key={k || "all"} href={link({ k })} className={`rounded-md px-2.5 py-1 ${kind === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush>
          {rows.length ? (
            <ul className="divide-y divide-cx-line">
              {rows.map((c) => (
                <li key={c.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-[14px] font-medium text-cx-text">{c.title}</span>
                    <span className="text-[12.5px] text-cx-muted">{COMPLAINT_KIND[c.kind]} · {cat(c.category)} · {c.student_name ?? ""}{c.room ? ` · ${c.room}` : ""} · {fmtWhen(c.created_at)}{c.raised_by_family ? " · from the family" : ""}</span>
                    <span className="ml-auto"><Status tone={c.status === "open" ? "warn" : c.status === "in_progress" ? "ok" : "off"}>{COMPLAINT_STATUS[c.status]}</Status></span>
                  </div>
                  {c.detail && <p className="mt-1 whitespace-pre-line text-[13px] text-cx-text-2">{c.detail}</p>}
                  {c.assigned_name && <p className="mt-1 text-[12.5px] text-cx-muted">With {c.assigned_name}</p>}
                  {c.resolution && <p className="mt-1 text-[13px] text-cx-text-2">Done: {c.resolution}</p>}
                  {s.canAct && c.can_act && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {(c.status === "open" || c.status === "in_progress") && (
                        <>
                          <ActionForm action={complaintStep} className="flex gap-1.5"><Hidden name="id" value={c.id} /><Hidden name="step" value="assign" />
                            <select name="staff" aria-label="Assign to" className={`${inputBase} w-44`} defaultValue={c.assigned_staff_id ?? s.ctx.staff.id}>
                              {people.length ? people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>) : <option value={s.ctx.staff.id}>Me</option>}
                            </select><Submit className={btnGhost} pending="Saving">Assign</Submit></ActionForm>
                          <ActionForm action={complaintStep} className="flex gap-1.5"><Hidden name="id" value={c.id} /><Hidden name="step" value="resolve" />
                            <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">What was done <input name="note" required maxLength={500} placeholder="What was done" aria-label="What was done" className={`${inputBase} w-48`} /></label><Submit className={btnPrimary} pending="Saving">Resolve</Submit></ActionForm>
                          {c.kind === "room_change" && c.student_id && <Link href={`/hostel/rooms${s.qs}`} className="text-[13px] font-medium text-cx-link hover:underline">Move in Rooms and beds</Link>}
                        </>
                      )}
                      {c.status === "resolved" && <ActionForm action={complaintStep}><Hidden name="id" value={c.id} /><Hidden name="step" value="close" /><Submit className={btnGhost} pending="Saving">Close</Submit></ActionForm>}
                      {(c.status === "resolved" || c.status === "closed") && <ActionForm action={complaintStep}><Hidden name="id" value={c.id} /><Hidden name="step" value="reopen" /><Submit className={btnGhost} pending="Saving">Reopen</Submit></ActionForm>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>Nothing here.</Empty>}
        </Section>
        {s.canAct && (
          <Section title="Write one down">
            <ActionForm action={raiseComplaint} className="space-y-3" reset>
              <div><label className={labelCls} htmlFor="kind">Kind</label>
                <select id="kind" name="kind" className={inputCls}><option value="complaint">Complaint</option><option value="room_change">Room change request</option><option value="discipline">Discipline note (staff only)</option></select></div>
              <div><label className={labelCls} htmlFor="student">Student</label>
                <select id="student" name="student" className={inputCls} required>{residents.map((r) => <option key={r.student_id} value={r.student_id}>{r.student_name} · {r.room}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="category">About</label>
                <select id="category" name="category" className={inputCls} defaultValue="other">{COMPLAINT_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="title">Title</label><input id="title" name="title" required minLength={3} maxLength={120} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="detail">Details (optional)</label><textarea id="detail" name="detail" maxLength={1000} rows={3} className={inputCls} /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Save</Submit>
              <p className="text-[12px] text-cx-faint">No medical details here: health matters stay with the campus nurse in CampusTwin.</p>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
