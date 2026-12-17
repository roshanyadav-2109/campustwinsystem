import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf } from "@/lib/data";
import { PageHeader, Section, Table, td, Empty, Status, btnPrimary, btnGhost, linkCls } from "@/components/ui";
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
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Automatic follow-ups" sub="Messages, waits and tasks that run by themselves for each enquiry. Checked every few minutes.">
        <ActionForm action={runJourneysNow}><Submit className={btnGhost} pending="Running">Run now</Submit></ActionForm>
      </PageHeader>
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Follow-up" }, { label: "Starts when" }, { label: "In it now", right: true }, { label: "Finished", right: true }, { label: "Stopped", right: true }, { label: "" }]}>
            {list.map((j) => (
              <tr key={j.id}>
                <td className={td}><Link href={`/setup/journeys/${j.id}`} className={linkCls}>{j.name}</Link></td>
                <td className={td}>{TRIGGER_NAME[j.trigger] ?? j.trigger}{j.stage ? `: ${j.stage}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(j.id)?.running ?? 0}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(j.id)?.done ?? 0}</td>
                <td className={`${td} text-right tabular-nums`}>{c.get(j.id)?.stopped ?? 0}</td>
                <td className={td}><Status tone={j.status === "active" ? "ok" : "off"}>{j.status === "active" ? "On" : "Paused"}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No automatic follow-ups yet.</Empty>}
      </Section>
      <Section title="Add a follow-up">
        <ActionForm action={saveJourney} className="space-y-3"><JourneyFields sources={sources.map((s) => ({ id: s.id, name: s.name }))} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
      </Section>
    </div>
  );
}
