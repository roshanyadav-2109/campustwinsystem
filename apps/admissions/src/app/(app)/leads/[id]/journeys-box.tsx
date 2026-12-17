import { loose } from "@/lib/loose";
import type { Ctx } from "@/lib/context";
import { when } from "@/lib/leads";
import { Section, Status, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { stopRun } from "../../setup/journeys/actions";
import { RUN_STATE } from "../../setup/journeys/words";

type Run = { run: number; journey: string; status: string; pos: number; next_at: string; stop_reason: string | null; log: { at: string; outcome: string }[] };

// The automatic follow-ups this enquiry is in, with what each did (1053).
export async function JourneysBox({ ctx, leadId, canWork }: { ctx: Ctx; leadId: number; canWork: boolean }) {
  const { data } = await loose(ctx.db).rpc("lead_journeys", { p_org: ctx.org.id, p_lead: leadId });
  const runs = (data ?? []) as Run[];
  if (!runs.length) return null;
  return (
    <Section title="Automatic follow-ups" flush>
      <ul className="divide-y divide-cx-line">
        {runs.map((r) => (
          <li key={r.run} className="px-5 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13.5px] font-medium text-cx-text">{r.journey}</p>
              <Status tone={r.status === "running" ? "ok" : "off"}>{RUN_STATE[r.status] ?? r.status}</Status>
            </div>
            {r.status === "running" && <p className="text-[12.5px] text-cx-muted">Next: step {r.pos}, {when(r.next_at)}</p>}
            {r.stop_reason && <p className="text-[12.5px] text-cx-muted">{r.stop_reason}</p>}
            <details className="mt-1"><summary className="cursor-pointer text-[12.5px] text-cx-link">What it did</summary>
              <ul className="mt-1 space-y-0.5 text-[12.5px] text-cx-text-2">{r.log.map((g, i) => <li key={i}>{when(g.at)}: {g.outcome}</li>)}</ul>
            </details>
            {canWork && (r.status === "running" || r.status === "paused") && (
              <ActionForm action={stopRun} className="mt-1"><input type="hidden" name="run" value={r.run} /><input type="hidden" name="lead" value={leadId} /><Submit className={btnQuiet} pending="Stopping">Stop for this enquiry</Submit></ActionForm>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
