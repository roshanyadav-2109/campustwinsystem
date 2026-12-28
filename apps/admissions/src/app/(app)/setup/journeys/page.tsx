import { PhoneJourneys } from "@/phone/setup/journeys";
import { onPhone } from "@/phone/on-phone";
import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { Panel } from "@/components/panel";
import { STAGE_NAME } from "@/lib/leads";
import { ActionForm, Submit } from "@/components/action-form";
import { saveJourney, runJourneysNow } from "./actions";
import { JourneyFields, type Journey } from "./journey-fields";
import { TRIGGER_NAME } from "./words";

export const metadata = { title: "Automatic follow-ups" };
export const dynamic = "force-dynamic";

// Automatic follow-ups (1053): a list of steps that runs by itself for each enquiry that matches.
export default async function Journeys() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data }, { data: counts }, sources] = await Promise.all([
    db.from("journey").select("id, name, trigger, stage, source_id, utm_campaign, stop_on, day_cap, office_hours, status").eq("org_id", ctx.org.id).order("name"),
    db.rpc("journey_counts", { p_org: ctx.org.id }), sourcesOf(ctx),
  ]);
  const list = (data ?? []) as Journey[];
  const c = new Map(((counts ?? []) as { journey_id: number; running: number; done: number; stopped: number }[]).map((x) => [x.journey_id, x]));
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Automatic follow-ups">
        <ActionForm action={runJourneysNow}><Submit className={btnGhost} pending="Running">Run now</Submit></ActionForm>
        <Panel button="Add follow-up" title="Add follow-up" className={btnPrimary}>
          <ActionForm action={saveJourney} className="space-y-4"><JourneyFields sources={sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && list.length ? <PhoneJourneys rows={list.map((j) => ({ id: j.id, name: j.name, starts: `${TRIGGER_NAME[j.trigger] ?? j.trigger}${j.stage ? `: ${STAGE_NAME[j.stage] ?? j.stage}` : ""}`, running: c.get(j.id)?.running ?? 0, on: j.status === "active" }))} /> : (
      <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Follow-up" }, { label: "In it now", right: true }, { label: "Finished", right: true, hide: true }, { label: "Stopped", right: true, hide: true }, { label: "State", right: true }]}>
            {list.map((j) => (
              <tr key={j.id}>
                <td className={td}><Link href={`/setup/journeys/${j.id}`} className={linkCls}>{j.name}</Link><span className="block text-[12.5px] text-cx-muted">{TRIGGER_NAME[j.trigger] ?? j.trigger}{j.stage ? `: ${STAGE_NAME[j.stage] ?? j.stage}` : ""}</span></td>
                <td className={`${td} text-right font-semibold tabular-nums`}>{c.get(j.id)?.running ?? 0}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{c.get(j.id)?.done ?? 0}</td>
                <td className={`${tdHide} text-right tabular-nums`}>{c.get(j.id)?.stopped ?? 0}</td>
                <td className={`${td} text-right`}><Status tone={j.status === "active" ? "ok" : "off"}>{j.status === "active" ? "On" : "Paused"}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No automatic follow-ups yet</Empty>}
      </Section>
      )}
    </div>
  );
}
