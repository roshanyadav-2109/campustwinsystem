import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf } from "@/lib/data";
import { fmtWhen } from "@/lib/format";
import { STAGE_NAME } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, Status, inputBase, inputCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveEvent, markReg, addToEvent } from "../actions";
import { EventFields, KINDS, type Ev } from "../event-fields";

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
      <Submit className={r.status === status ? btnPrimary : btnGhost} pending="...">{label}</Submit></ActionForm>
  );
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title={e.title} sub={`${KIND[e.kind] ?? e.kind} · ${fmtWhen(e.starts_at)}${e.venue ? ` · ${e.venue}` : ""}`}>
        <Link href="/events" className={btnGhost}>All events</Link>
      </PageHeader>
      {link && (
        <Section title="Registration page" desc="Share it anywhere. Add ?utm_source=...&utm_campaign=... to see which ad or post brought people.">
          <input readOnly aria-label="Registration link" value={link} className={`${inputCls} font-mono text-[12.5px]`} />
        </Section>
      )}
      <Section title={`Registered (${regs.filter((r) => r.status !== "cancelled").length}${e.capacity ? ` of ${e.capacity}` : ""})`} flush>
        {regs.length ? (
          <Table head={[{ label: "Person" }, { label: "Stage" }, { label: "Came?" }, { label: "" }]}>
            {regs.map((r) => (
              <tr key={r.reg_id}>
                <td className={td}><Link href={`/leads/${r.lead_id}`} className={linkCls}>{r.full_name}</Link><span className="block text-[12px] text-cx-muted">{r.lead_no} · {r.phone ?? r.email ?? ""}</span></td>
                <td className={td}>{STAGE_NAME[r.stage] ?? r.stage}</td>
                <td className={td}><Status tone={r.status === "attended" ? "ok" : r.status === "no_show" ? "bad" : "off"}>{STATE[r.status] ?? r.status}</Status></td>
                <td className={td}><div className="flex justify-end gap-2">{mark(r, "attended", "Came")}{mark(r, "no_show", "Did not come")}</div></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nobody yet.</Empty>}
        {ctx.isCounsellor && (
          <div className="border-t border-cx-line px-5 py-3">
            <ActionForm action={addToEvent} className="flex flex-wrap items-end gap-2"><input type="hidden" name="event" value={e.id} />
              <input name="lead_no" placeholder="Enquiry number" aria-label="Enquiry number" className={`${inputBase} w-48`} /><Submit className={btnGhost} pending="Adding">Add an enquiry</Submit></ActionForm>
          </div>
        )}
      </Section>
      {ctx.isHead && (
        <Section title="Settings">
          <ActionForm action={saveEvent} className="space-y-3">
            <EventFields e={e} programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} sources={sources.map((s) => ({ id: s.id, name: s.name }))} templates={(tp ?? []) as { id: number; name: string; channel: string }[]} />
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
