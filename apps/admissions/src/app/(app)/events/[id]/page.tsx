import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf } from "@/lib/data";
import { fmtWhen } from "@/lib/format";
import { STAGE_NAME } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, Chip, Facts, Kpi, kpiStrip, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { Student } from "@/components/people";
import { StageChip } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveEvent, markReg, addToEvent } from "../actions";
import { EventFields, KINDS, type Ev } from "../event-fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneEvent } from "@/phone/events/event";

export const dynamic = "force-dynamic";
export const metadata = { title: "Event" };
const KIND = Object.fromEntries(KINDS);
type Reg = { reg_id: number; lead_id: number; lead_no: string; full_name: string; phone: string | null; email: string | null; stage: string; status: string; via: string; created_at: string };
const STATE: Record<string, string> = { registered: "Registered", attended: "Came", no_show: "Did not come", cancelled: "Cancelled" };

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("event").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const e = data as Ev | null;
  if (!e) notFound();
  const [{ data: rs }, programmes, sources, { data: tp }, h] = await Promise.all([
    db.rpc("event_roster", { p_org: ctx.org.id, p_event: e.id }), programmesOf(ctx), sourcesOf(ctx),
    ctx.isHead ? db.from("template").select("id, name, channel").eq("org_id", ctx.org.id).eq("is_active", true).order("name") : Promise.resolve({ data: [] }),
    headers(),
  ]);
  const regs = (rs ?? []) as Reg[];
  const link = ctx.publicCode ? `https://${h.get("host") ?? ""}/event/${ctx.publicCode}/${e.slug}` : null;
  const mark = (r: Reg, status: string, label: string) => (
    <ActionForm action={markReg}><input type="hidden" name="reg" value={r.reg_id} /><input type="hidden" name="event" value={e.id} /><input type="hidden" name="status" value={status} />
      <Submit className={btnGhost} pending="...">{label}</Submit></ActionForm>
  );
  const count = (s: string) => regs.filter((r) => r.status === s).length;
  const registered = regs.filter((r) => r.status !== "cancelled").length;
  const state = (r: Reg) => <Status tone={r.status === "attended" ? "ok" : r.status === "no_show" ? "bad" : "off"}>{STATE[r.status] ?? r.status}</Status>;
  const acts = (r: Reg) => (
    <>
      {r.status !== "attended" && mark(r, "attended", "Came")}
      {r.status !== "no_show" && (
        <Panel button={<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>} label={`More for ${r.full_name}`} title={r.full_name} className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-cx-hover">
          {mark(r, "no_show", "Did not come")}
        </Panel>
      )}
    </>
  );
  const about = (
    <Section className="min-w-0">
      <Facts rows={[["Kind", KIND[e.kind] ?? e.kind], ["When", fmtWhen(e.starts_at)], ...(e.venue ? [["Venue", e.venue] as [string, string]] : []),
        ...(e.online_link ? [["Online", <a key="l" href={e.online_link} target="_blank" rel="noopener noreferrer" className={linkCls}>Join link</a>] as [string, React.ReactNode]] : []),
        ["Places", e.capacity ?? "No limit"], ["Registration", <Chip key="r" tone={e.is_open ? "ok" : "off"}>{e.is_open ? "Open" : "Closed"}</Chip>]]} />
      {link && <div className="mt-4"><label htmlFor="ev-page" className={labelCls}>Registration page</label><input id="ev-page" readOnly value={link} className={`${inputCls} text-[12.5px]`} /></div>}
    </Section>
  );
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title={e.title} back={{ href: "/events", label: "All events" }}>
        {ctx.isHead && (
          <Panel button="Edit event" title="Edit event" wide>
            <ActionForm action={saveEvent} className="space-y-4">
              <EventFields e={e} programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} sources={sources.map((s) => ({ id: s.id, name: s.name }))} templates={(tp ?? []) as { id: number; name: string; channel: string }[]} />
              <Submit className={btnPrimary}>Save</Submit>
            </ActionForm>
          </Panel>
        )}
        {ctx.isCounsellor && (
          <Panel button="Add enquiry" title="Add enquiry" className={btnPrimary}>
            <ActionForm action={addToEvent} className="space-y-4"><input type="hidden" name="event" value={e.id} />
              <div><label htmlFor="ev-no" className={labelCls}>Enquiry number<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="ev-no" name="lead_no" required className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Adding">Add to the event</Submit></ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? (
        <PhoneEvent registered={registered} came={count("attended")} missed={count("no_show")} about={about}
          people={regs.map((r) => ({ id: r.reg_id, lead_id: r.lead_id, name: r.full_name, small: r.phone ?? r.email ?? r.lead_no, state: r.status === "registered" ? null : state(r), actions: <div className="flex shrink-0 gap-1">{acts(r)}</div> }))} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          {about}
          <div className="min-w-0">
            <div className={kpiStrip}>
              <Kpi label="Registered" value={e.capacity ? <>{registered}<span className="text-[15px] font-normal text-cx-muted">/{e.capacity}</span></> : registered} />
              <Kpi label="Came" value={count("attended")} ink="green" />
              <Kpi label="Did not come" value={count("no_show")} ink="red" />
            </div>
            <Section className="pt-4" flush>
              {regs.length ? (
                <Table head={[{ label: "Person" }, { label: "Stage", hide: true }, { label: "Came?", hide: true }, { label: <span className="sr-only">Mark</span>, right: true }]}>
                  {regs.map((r) => (
                      <tr key={r.reg_id}>
                        <td className={`${td} max-w-[220px]`}><Student href={`/leads/${r.lead_id}`} name={r.full_name} small={r.phone ?? r.email ?? r.lead_no} />{r.status !== "registered" && <span className="mt-1 block md:hidden">{state(r)}</span>}</td>
                        <td className={tdHide}><StageChip stage={r.stage}>{STAGE_NAME[r.stage] ?? r.stage}</StageChip></td>
                        <td className={tdHide}>{state(r)}</td>
                        <td className={td}><div className="flex justify-end gap-2">
                          {acts(r)}
                        </div></td>
                      </tr>
                  ))}
                </Table>
              ) : <Empty>Nobody yet</Empty>}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
