import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf } from "@/lib/data";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Meter, btnPrimary } from "@/components/ui";
import { ActionMark } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveEvent } from "./actions";
import { EventFields, KINDS, type Ev } from "./event-fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneEvents } from "@/phone/events/events";

export const metadata = { title: "Events and visits" };
export const dynamic = "force-dynamic";
const KIND = Object.fromEntries(KINDS);

// Webinars, campus visits, open days and fairs (1055).
export default async function Events() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data }, { data: counts }, programmes, sources, { data: tp }] = await Promise.all([
    db.from("event").select("id, kind, title, starts_at, capacity, is_open, slug").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1).order("starts_at", { ascending: false }).limit(300),
    db.rpc("event_counts", { p_org: ctx.org.id }), programmesOf(ctx), sourcesOf(ctx),
    ctx.isHead ? db.from("template").select("id, name, channel").eq("org_id", ctx.org.id).eq("is_active", true).order("name") : Promise.resolve({ data: [] }),
  ]);
  const list = (data ?? []) as Ev[];
  const c = new Map(((counts ?? []) as { event_id: number; registered: number; attended: number; applied: number }[]).map((x) => [x.event_id, x]));
  const most = Math.max(1, ...list.map((e) => c.get(e.id)?.registered ?? 0));
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Events and visits"><YearPicker />
        {ctx.isHead && (
          <Panel button="Add event" title="Add event" className={btnPrimary} wide>
            <ActionForm action={saveEvent} className="space-y-4">
              <EventFields programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} sources={sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} templates={(tp ?? []) as { id: number; name: string; channel: string }[]} />
              <Submit className={btnPrimary} pending="Adding">Add event</Submit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone && list.length ? <PhoneEvents rows={list.map((e) => ({ id: e.id, title: e.title, starts_at: e.starts_at, capacity: e.capacity, is_open: e.is_open, registered: c.get(e.id)?.registered ?? 0 }))} /> : <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Event" }, { label: "When", hide: true }, { label: "Registered", width: "26%" }, { label: "Came", right: true }, { label: "Applied", right: true, hide: true }]}>
            {list.map((e) => {
              const n = c.get(e.id)?.registered ?? 0;
              return (
                <tr key={e.id}>
                  <td className={`${td} max-w-[180px] md:max-w-[360px]`}>
                    <Link href={`/events/${e.id}`} className="group flex min-w-0 items-center gap-3">
                      <span className="hidden sm:block"><ActionMark kind="visit" /></span>
                      <span className="min-w-0"><span className="block truncate text-[13.5px] font-medium group-hover:text-cx-link">{e.title}</span><span className="block truncate text-[12.5px] text-cx-muted">{KIND[e.kind] ?? e.kind}</span><span className="block text-[12.5px] text-cx-muted md:hidden">{fmtWhen(e.starts_at)}</span></span>
                    </Link>
                  </td>
                  <td className={`${tdHide} whitespace-nowrap`}>{fmtWhen(e.starts_at)}{!e.is_open && <span className="ml-2.5"><Chip tone="off">Closed</Chip></span>}</td>
                  <td className={td}>{e.capacity ? <Meter value={n} of={e.capacity} label={`${n} of ${e.capacity} places taken`} /> : (
                    <span className="flex items-center gap-3 tabular-nums"><span aria-hidden="true" className="h-[8px] min-w-[40px] flex-1 rounded-full bg-[#dfe9f7]"><span className="block h-full rounded-full bg-cx-blue" style={{ width: `${(n / most) * 100}%` }} /></span><span className="font-semibold">{n}</span></span>
                  )}</td>
                  <td className={`${td} text-right font-semibold tabular-nums`}>{c.get(e.id)?.attended ?? 0}</td>
                  <td className={`${tdHide} text-right font-semibold tabular-nums`}>{c.get(e.id)?.applied ?? 0}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No events yet</Empty>}
      </Section>}
    </div>
  );
}
