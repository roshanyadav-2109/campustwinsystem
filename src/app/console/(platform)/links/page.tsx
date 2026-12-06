/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerEmail } from "@/lib/owner";
import { ZoneHeader, Kpi, kpiStrip } from "@/components/console/table";
import { Section, btnGhost } from "@/components/console/ui";
import { ActForm } from "@/components/console/link-forms";
import { retryEvent, discardEvent } from "@/app/console/link-actions";
import { isoFromNow } from "@/lib/clock";

export const metadata = { title: "Product links" };

type Ev = { id: number; account_id: string; source_product: string; kind: string; attempts: number; last_error: string | null; created_at: string; next_try: string; status: string };
const when = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

// Product links (0561-0562): registered links and handlers, the event queue, and the dead letters (retry or discard).
export default async function LinksPage() {
  if (!(await getOwnerEmail())) redirect("/console");
  const core = (createAdminClient() as any).schema("core");
  const day = isoFromNow(-24 * 3600 * 1000);
  const count = (q: any) => q.then((r: any) => r.count ?? 0);
  const [pending, waiting, dead, done24, defs, handlers, settings, deadList, failingList, accounts] = await Promise.all([
    count(core.from("link_event").select("id", { count: "exact", head: true }).eq("status", "pending")),
    count(core.from("link_event").select("id", { count: "exact", head: true }).eq("status", "pending").gt("attempts", 0)),
    count(core.from("link_event").select("id", { count: "exact", head: true }).eq("status", "dead")),
    count(core.from("link_event").select("id", { count: "exact", head: true }).eq("status", "done").gte("created_at", day)),
    core.from("link_def").select("key, name, product_a, product_b").order("sort"),
    core.from("link_handler").select("id, event_kind, link_key, target_product, handler_schema, handler_name, active").order("event_kind"),
    core.from("link_setting").select("link_key, enabled"),
    core.from("link_event").select("id, account_id, source_product, kind, attempts, last_error, created_at, next_try, status").eq("status", "dead").order("created_at", { ascending: false }).limit(100),
    core.from("link_event").select("id, account_id, source_product, kind, attempts, last_error, created_at, next_try, status").eq("status", "pending").gt("attempts", 0).order("next_try").limit(50),
    core.from("institution_account").select("id, name").limit(2000),
  ]);
  const accName = new Map(((accounts.data ?? []) as { id: string; name: string }[]).map((a) => [a.id, a.name]));
  const onCount = new Map<string, number>();
  ((settings.data ?? []) as { link_key: string; enabled: boolean }[]).forEach((s) => { if (s.enabled) onCount.set(s.link_key, (onCount.get(s.link_key) ?? 0) + 1); });

  const Row = ({ e, actions }: { e: Ev; actions: boolean }) => (
    <li className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
      <span className="min-w-0 max-w-[640px]">
        <span className="block text-[13.5px] font-medium text-cx-text">{e.kind} <span className="font-normal text-cx-muted">from {e.source_product} · #{e.id}</span></span>
        <span className="block text-[12.5px] text-cx-muted">{accName.get(e.account_id) ?? e.account_id} · {when(e.created_at)} · {e.attempts} {e.attempts === 1 ? "try" : "tries"}{e.status === "pending" ? ` · next ${when(e.next_try)}` : ""}</span>
        {e.last_error && <span className="mt-0.5 block break-words text-[12.5px] text-rose-700">{e.last_error}</span>}
      </span>
      {actions && (
        <span className="flex items-center gap-2">
          <ActForm action={retryEvent} submit="Retry" btn={btnGhost} className="flex items-center gap-2"><input type="hidden" name="id" value={e.id} /></ActForm>
          <ActForm action={discardEvent} submit="Discard" btn={btnGhost} className="flex items-center gap-2"><input type="hidden" name="id" value={e.id} /></ActForm>
        </span>
      )}
    </li>
  );

  return (
    <div>
      <ZoneHeader title="Product links" sub="Events one product sends to another. Delivered every minute; a failure is tried again with growing gaps, and after 8 tries it waits here." />
      <div className={kpiStrip}>
        <Kpi label="Waiting" value={pending} sub={`${waiting} being retried`} />
        <Kpi label="Dead letters" value={dead} />
        <Kpi label="Delivered (24 h)" value={done24} />
        <Kpi label="Links registered" value={(defs.data ?? []).length} />
      </div>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Section title="Dead letters" desc="Fix the cause, then Retry. Discard closes an event without delivering it. Both are recorded in the audit log." flush>
            {(deadList.data ?? []).length === 0 ? <p className="px-5 py-6 text-[13.5px] text-cx-muted">None.</p> : (
              <ul className="divide-y divide-cx-line">{((deadList.data ?? []) as Ev[]).map((e) => <Row key={e.id} e={e} actions />)}</ul>
            )}
          </Section>
          <Section title="Being retried" flush>
            {(failingList.data ?? []).length === 0 ? <p className="px-5 py-6 text-[13.5px] text-cx-muted">None.</p> : (
              <ul className="divide-y divide-cx-line">{((failingList.data ?? []) as Ev[]).map((e) => <Row key={e.id} e={e} actions={false} />)}</ul>
            )}
          </Section>
        </div>
        <div className="space-y-4">
          <Section title="Links" flush>
            {(defs.data ?? []).length === 0 ? <p className="px-5 py-6 text-[13.5px] text-cx-muted">No links registered yet.</p> : (
              <ul className="divide-y divide-cx-line">
                {((defs.data ?? []) as { key: string; name: string; product_a: string; product_b: string }[]).map((x) => (
                  <li key={x.key} className="px-5 py-2.5">
                    <span className="block text-[13.5px] font-medium text-cx-text">{x.name}</span>
                    <span className="block text-[12px] text-cx-muted">{x.product_a} and {x.product_b} · on for {onCount.get(x.key) ?? 0}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Handlers" flush>
            {(handlers.data ?? []).length === 0 ? <p className="px-5 py-6 text-[13.5px] text-cx-muted">No handlers registered yet.</p> : (
              <ul className="divide-y divide-cx-line">
                {((handlers.data ?? []) as { id: number; event_kind: string; link_key: string; target_product: string; handler_schema: string; handler_name: string; active: boolean }[]).map((h) => (
                  <li key={h.id} className="px-5 py-2.5 text-[12.5px] text-cx-text-2">
                    <span className="font-medium text-cx-text">{h.event_kind}</span> to {h.target_product} ({h.handler_schema}.{h.handler_name}){h.active ? "" : " · off"}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
