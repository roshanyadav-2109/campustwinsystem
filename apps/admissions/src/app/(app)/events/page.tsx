import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf } from "@/lib/data";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveEvent } from "./actions";
import { EventFields, KINDS, type Ev } from "./event-fields";

export const metadata = { title: "Events and visits" };
export const dynamic = "force-dynamic";
const KIND = Object.fromEntries(KINDS);

// Webinars, campus visits, open days and fairs (1055).
export default async function Events() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: counts }, programmes, sources, { data: tp }] = await Promise.all([
    db.from("event").select("id, kind, title, starts_at, capacity, is_open, slug").eq("org_id", ctx.org.id).order("starts_at", { ascending: false }).limit(300),
    db.rpc("event_counts", { p_org: ctx.org.id }), programmesOf(ctx), sourcesOf(ctx),
    ctx.isHead ? db.from("template").select("id, name, channel").eq("org_id", ctx.org.id).eq("is_active", true).order("name") : Promise.resolve({ data: [] }),
  ]);
  const list = (data ?? []) as Ev[];
  const c = new Map(((counts ?? []) as { event_id: number; registered: number; attended: number; applied: number }[]).map((x) => [x.event_id, x]));
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Events and visits" sub="Webinars, campus visits, open days and fairs. Everyone who registers becomes an enquiry." />
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Event" }, { label: "When" }, { label: "Registered", right: true }, { label: "Came", right: true }, { label: "Applied", right: true }]}>
            {list.map((e) => (
              <tr key={e.id}>
                <td className={td}><Link href={`/events/${e.id}`} className={linkCls}>{e.title}</Link><span className="block text-[12px] text-cx-muted">{KIND[e.kind] ?? e.kind}{e.is_open ? "" : " · closed"}</span></td>
                <td className={`${td} whitespace-nowrap`}>{fmtWhen(e.starts_at)}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(e.id)?.registered ?? 0}{e.capacity ? ` / ${e.capacity}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(e.id)?.attended ?? 0}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(e.id)?.applied ?? 0}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No events yet.</Empty>}
      </Section>
      {ctx.isHead && (
        <Section title="Add an event">
          <ActionForm action={saveEvent} className="space-y-3">
            <EventFields programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} sources={sources.map((s) => ({ id: s.id, name: s.name }))} templates={(tp ?? []) as { id: number; name: string; channel: string }[]} />
            <Submit className={btnPrimary} pending="Adding">Add</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
