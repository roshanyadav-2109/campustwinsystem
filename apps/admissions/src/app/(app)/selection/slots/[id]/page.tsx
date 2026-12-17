import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf, programmesOf } from "@/lib/data";
import { BOOKING_STATE, SLOT_KIND, type RosterRow, type Slot } from "@/lib/selection";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { SlotFields } from "../slot-fields";
import { deleteSlot, markAttendance, saveScore, saveSlot } from "../../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Slot" };

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
type MyScore = { application_id: number; marks: Record<string, number>; remarks: string | null };

export default async function SlotPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("slot").select("id, kind, programme_id, title, starts_at, ends_at, venue, online_link, capacity, panel, criteria, is_open").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const s = data as Slot | null;
  if (!s) notFound();
  const [{ data: roster }, { data: mine }, programmes, people] = await Promise.all([
    db.rpc("slot_roster", { p_org: ctx.org.id, p_slot: s.id }),
    db.from("score").select("application_id, marks, remarks").eq("slot_id", s.id).eq("panelist", ctx.userId).limit(5000),
    programmesOf(ctx), peopleOf(ctx),
  ]);
  const rows = (roster ?? []) as RosterRow[];
  const myScores = new Map(((mine ?? []) as MyScore[]).map((m) => [m.application_id, m]));
  const onPanel = s.panel.includes(ctx.userId);
  const canMark = ctx.isHead || onPanel;
  const prog = s.programme_id == null ? "Every programme" : programmes.find((p) => p.id === s.programme_id)?.name ?? "A programme";
  const panel = s.panel.map((i) => people.find((p) => p.user_id === i)).filter(Boolean).map((p) => p!.name || p!.email).join(", ");
  const maxTotal = s.criteria.reduce((a, c) => a + Number(c.max), 0);
  const att = (r: RosterRow, attended: boolean) => (
    <ActionForm action={markAttendance}>
      <input type="hidden" name="booking" value={r.booking_id} /><input type="hidden" name="slot" value={s.id} /><input type="hidden" name="attended" value={attended ? "1" : "0"} />
      <Submit className={r.status === (attended ? "attended" : "absent") ? btnPrimary : btnGhost} pending="Saving">{attended ? "Present" : "Absent"}</Submit>
    </ActionForm>
  );
  return (
    <div className="max-w-[1040px] space-y-4">
      <PageHeader title={s.title} sub={`${SLOT_KIND[s.kind]} · ${prog} · ${fmtWhen(s.starts_at)}`}>
        <Link href="/selection/slots" className={btnGhost}>All slots</Link>
      </PageHeader>
      <Section title="Details">
        <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-y-1.5 text-[13.5px]">
          <dt className="text-cx-muted">Venue</dt><dd className="text-cx-text">{s.venue || "Not given"}</dd>
          <dt className="text-cx-muted">Online link</dt><dd className="break-all text-cx-text">{s.online_link ? <a href={s.online_link} target="_blank" rel="noopener noreferrer" className={linkCls}>{s.online_link}</a> : "None"}</dd>
          <dt className="text-cx-muted">Places</dt><dd className="text-cx-text">{rows.length} booked of {s.capacity}</dd>
          <dt className="text-cx-muted">Panel</dt><dd className="text-cx-text">{panel || "None"}</dd>
          <dt className="text-cx-muted">Scorecard</dt><dd className="text-cx-text">{s.criteria.map((c) => `${c.label} (${c.max})`).join(", ")}</dd>
        </dl>
      </Section>
      <Section title="People booked" desc={canMark ? "Mark who came, then give marks. The applicant's mark is the average of the panel." : "Only the panel and admissions heads mark attendance and give marks."} flush>
        {rows.length ? (
          <div className="divide-y divide-cx-line">
            {rows.map((r) => {
              const m = myScores.get(r.application_id);
              return (
                <div key={r.booking_id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/applications/${r.application_id}`} className={linkCls}>{r.full_name}</Link>
                      <span className="ml-2 text-[12.5px] text-cx-muted">{r.app_no}</span>
                      <p className="text-[12.5px] text-cx-muted">
                        {BOOKING_STATE[r.status]} · My mark {r.my_total != null ? `${r.my_total}%` : "not given"} · Panel average {r.panel_avg != null ? `${r.panel_avg}% (${r.scored_by} gave marks)` : "none yet"}
                      </p>
                    </div>
                    {canMark && <div className="flex gap-2">{att(r, true)}{att(r, false)}</div>}
                  </div>
                  {canMark && r.status !== "absent" && (
                    <details className="mt-2">
                      <summary className={`${btnGhost} cursor-pointer list-none`}>{r.my_total != null ? "Change my marks" : "Give marks"}</summary>
                      <ActionForm action={saveScore} className="mt-3 grid gap-3 rounded-md border border-cx-line p-4 sm:grid-cols-2">
                        <input type="hidden" name="application" value={r.application_id} /><input type="hidden" name="kind" value={s.kind} /><input type="hidden" name="slot" value={s.id} />
                        {s.criteria.map((c) => (
                          <div key={c.key}><label htmlFor={`m-${r.booking_id}-${c.key}`} className={labelCls}>{c.label} (out of {c.max})<Req /></label>
                            <input id={`m-${r.booking_id}-${c.key}`} name={`m_${c.key}`} type="number" min={0} max={c.max} step="any" required defaultValue={m?.marks?.[c.key] ?? ""} className={inputCls} /></div>
                        ))}
                        <div className="sm:col-span-2"><label htmlFor={`rm-${r.booking_id}`} className={labelCls}>Remarks</label>
                          <textarea id={`rm-${r.booking_id}`} name="remarks" rows={2} maxLength={1000} defaultValue={m?.remarks ?? ""} className={inputCls} /></div>
                        <div className="sm:col-span-2 flex items-center gap-3"><Submit className={btnPrimary} pending="Saving">Save marks</Submit><span className="text-[12.5px] text-cx-muted">Total out of {maxTotal}</span></div>
                      </ActionForm>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        ) : <p className="px-5 py-8 text-center text-[13.5px] text-cx-muted">Nobody has booked this slot yet.</p>}
      </Section>
      {ctx.isHead && (
        <Section title="Change this slot">
          <ActionForm action={saveSlot} className="space-y-3"><SlotFields s={s} programmes={programmes} people={people} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
          <ActionForm action={deleteSlot} className="mt-4 border-t border-cx-line pt-3">
            <input type="hidden" name="id" value={s.id} />
            <Submit className={btnQuiet} pending="Removing">Remove this slot (only when nobody is booked)</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
