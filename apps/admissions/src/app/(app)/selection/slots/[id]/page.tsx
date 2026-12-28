import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf, programmesOf } from "@/lib/data";
import { BOOKING_STATE, SLOT_KIND, type RosterRow, type Slot } from "@/lib/selection";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Facts, Meter, Chip, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { Staff, Student } from "@/components/people";
import { SlotFields } from "../slot-fields";
import { deleteSlot, markAttendance, saveScore, saveSlot } from "../../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneSlot } from "@/phone/selection/slot";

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
  const panel = s.panel.map((i) => people.find((p) => p.user_id === i)).filter(Boolean).map((p) => p!.name || p!.email);
  const maxTotal = s.criteria.reduce((a, c) => a + Number(c.max), 0);
  const att = (r: RosterRow, attended: boolean) => {
    const on = r.status === (attended ? "attended" : "absent");
    return (
      <ActionForm action={markAttendance}>
        <input type="hidden" name="booking" value={r.booking_id} /><input type="hidden" name="slot" value={s.id} /><input type="hidden" name="attended" value={attended ? "1" : "0"} />
        <Submit className={`h-8 whitespace-nowrap rounded-[5px] px-3 text-[12.5px] font-medium ${on ? (attended ? "bg-[#16a765] text-white" : "bg-[#d9304f] text-white") : "text-cx-text-2 hover:bg-white"}`} pending="Saving">{attended ? "Present" : "Absent"}</Submit>
      </ActionForm>
    );
  };
  const mark = (label: string, value: number | null, note?: string) => (
    <span className="w-[92px] shrink-0 text-[12.5px] text-cx-muted">{label}<span className="block text-[14px] font-semibold tabular-nums text-cx-text">{value != null ? `${value}%` : <span className="font-normal text-cx-faint">None</span>}{note && <span className="ml-1 text-[12px] font-normal text-cx-muted">{note}</span>}</span></span>
  );
  const controls = (r: RosterRow) => {
    const m = myScores.get(r.application_id);
    return canMark && (
                      <div className="flex items-center gap-2">
                        <div className="flex rounded-md bg-[#f1f2f7] p-0.5">{att(r, true)}{att(r, false)}</div>
                        {r.status !== "absent" && (
                          <Panel button={r.my_total != null ? "Change marks" : "Give marks"} title={r.full_name}>
                            <ActionForm action={saveScore} className="space-y-3">
                              <input type="hidden" name="application" value={r.application_id} /><input type="hidden" name="kind" value={s.kind} /><input type="hidden" name="slot" value={s.id} />
                              {s.criteria.map((c) => (
                                <div key={c.key}><label htmlFor={`m-${r.booking_id}-${c.key}`} className={labelCls}>{c.label} (out of {c.max})<Req /></label>
                                  <input id={`m-${r.booking_id}-${c.key}`} name={`m_${c.key}`} type="number" min={0} max={c.max} step="any" required defaultValue={m?.marks?.[c.key] ?? ""} className={inputCls} /></div>
                              ))}
                              <div><label htmlFor={`rm-${r.booking_id}`} className={labelCls}>Remarks</label>
                                <textarea id={`rm-${r.booking_id}`} name="remarks" rows={3} maxLength={1000} defaultValue={m?.remarks ?? ""} className={inputCls} /></div>
                              <div className="flex items-center gap-3"><Submit className={btnPrimary} pending="Saving">Save marks</Submit><span className="text-[12.5px] text-cx-muted">Total out of {maxTotal}</span></div>
                            </ActionForm>
                          </Panel>
                        )}
                      </div>
                    );
  };
  const facts: [React.ReactNode, React.ReactNode][] = [
    ["Kind", SLOT_KIND[s.kind]],
    ["Programme", prog],
    ["Venue", s.venue || <span className="text-cx-faint">Not given</span>],
    ["Online link", s.online_link ? <a href={s.online_link} target="_blank" rel="noopener noreferrer" className={`${linkCls} break-all`}>{s.online_link}</a> : <span className="text-cx-faint">None</span>],
    ["Panel", panel.length ? <span className="flex flex-col items-end gap-1.5">{panel.map((n) => <Staff key={n} name={n} />)}</span> : <span className="text-cx-faint">Nobody</span>],
    ...s.criteria.map((c): [React.ReactNode, React.ReactNode] => [c.label, `Out of ${c.max}`]),
  ];
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title={s.title} sub={fmtWhen(s.starts_at)} back={{ href: "/selection/slots", label: "All slots" }}>
        {ctx.isHead && (
          <Panel button="Change slot" title="Change this slot" wide>
            <ActionForm action={saveSlot} className="space-y-3"><SlotFields s={s} programmes={programmes} people={people} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
            <ActionForm action={deleteSlot} className="mt-5">
              <input type="hidden" name="id" value={s.id} />
              <Submit className={btnQuiet} pending="Removing">Remove this slot (only when nobody is booked)</Submit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? <PhoneSlot rows={rows} capacity={s.capacity} kind={SLOT_KIND[s.kind]} facts={facts} controls={controls} /> : <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section title="People booked" right={!canMark ? <Chip tone="off">Only the panel marks</Chip> : undefined} flush>
          {rows.length ? (
            <ul className="divide-y divide-cx-line">
              {rows.map((r) => {
                const m = myScores.get(r.application_id);
                return (
                  <li key={r.booking_id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-5 py-3">
                    <div className="min-w-[180px] flex-1"><Student href={`/applications/${r.application_id}`} name={r.full_name} small={r.app_no} /></div>
                    {!canMark && <Chip tone={r.status === "attended" ? "ok" : r.status === "absent" ? "bad" : "info"}>{BOOKING_STATE[r.status]}</Chip>}
                    {mark("My mark", r.my_total)}
                    {mark("Panel", r.panel_avg, r.panel_avg != null ? `by ${r.scored_by}` : undefined)}
                    {controls(r)}
                  </li>
                );
              })}
            </ul>
          ) : <Empty>Nobody has booked this slot yet</Empty>}
        </Section>
        <Section title="Details">
          <div className="mb-4"><Meter value={rows.length} of={s.capacity} label={`${rows.length} of ${s.capacity} places booked`} /></div>
          <Facts rows={facts} />
        </Section>
      </div>}
    </div>
  );
}
