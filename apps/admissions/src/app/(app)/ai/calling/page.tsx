import Link from "next/link";
import { after } from "next/server";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { aiOf } from "@/lib/ai";
import { settleOld } from "@/lib/ai-calling";
import { callsOf, MOOD_TONE } from "@/lib/ai-calls";
import { talkTime } from "@/lib/channels";
import { when, OUTCOME_NAME } from "@/lib/leads";
import { sessionOf } from "@/lib/session";
import { AiLocked } from "@/components/ai-offer";
import { AiButton } from "@/components/ai-parts";
import { Dial, SourceMark } from "@/components/dash/marks";
import { Student } from "@/components/people";
import { Chip, Empty, Kpi, kpiStrip, PageHeader, Section, Table, td, tdHide } from "@/components/ui";
import { YearPicker } from "@/components/year-picker";
import { onPhone } from "@/phone/on-phone";
import { PhoneCalls } from "@/phone/ai/calls";
import { aiCall } from "../../leads/[id]/ai-actions";

export const metadata = { title: "AI calling" };
export const dynamic = "force-dynamic";
type L = { id: number; full_name: string; phone: string; score: number; source: { name: string; kind: string } | null; programme: { code: string } | null };

// Who the AI can call next, and what came out of the calls it made.
export default async function AiCalling() {
  const ctx = await requireCounsellor();
  if (!(await aiOf(ctx)).features.includes("ai_calling")) return <div><PageHeader title="AI calling" /><AiLocked f="ai_calling" /></div>;
  after(() => settleOld(ctx.org.id));
  const [calls, { data }, phone, { data: going }] = await Promise.all([callsOf(ctx),
    loose(ctx.db).from("lead").select("id, full_name, phone, score, source:source!lead_source_id_fkey(name, kind), programme:programme!lead_programme_id_fkey(code)").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1)
      .is("merged_into", null).is("opted_out_at", null).not("phone", "is", null).eq("stage", "new").order("score", { ascending: false }).not("consent_at", "is", null).order("id").limit(8), onPhone(),
    loose(ctx.db).from("ai_call").select("lead_id").eq("org_id", ctx.org.id).eq("state", "calling")]);
  const busy = new Set(((going ?? []) as { lead_id: number }[]).map((x) => x.lead_id));
  const mine = calls.filter((c) => c.by_ai), next = (data ?? []) as L[], talked = mine.filter((c) => c.outcome === "connected"), secs = mine.reduce((a, c) => a + (c.seconds ?? 0), 0);
  return (
    <div>
      <PageHeader title="AI calling"><YearPicker /></PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Calls by AI" value={mine.length} /><Kpi label="Talked" value={talked.length} ink="green" /><Kpi label="Talk time" value={`${Math.round(secs / 60)} min`} ink="violet" /><Kpi label="Keen students" value={mine.filter((c) => c.mood === "Very interested" || c.mood === "Interested").length} ink="amber" />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <Section title="Call next" flush>
          {next.length ? <ul className="divide-y divide-cx-line">{next.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-5 py-2.5"><span className="min-w-0 flex-1"><Student href={`/leads/${l.id}`} name={l.full_name} small={l.programme?.code ?? "Not decided"} /></span>{l.source && <span className="hidden sm:inline-flex"><SourceMark kind={l.source.kind} name={l.source.name} /></span>}<Dial value={l.score} />{busy.has(l.id) ? <Chip tone="info">Calling</Chip> : <AiButton action={aiCall} lead={l.id} below>Call</AiButton>}</li>
          ))}</ul> : <Empty>Everyone new has been called</Empty>}
        </Section>
        <Section title="Calls made" flush>
          {!mine.length ? <Empty>No AI calls yet</Empty> : phone ? <PhoneCalls rows={mine} /> : (
            <Table head={[{ label: "Student" }, { label: "Result" }, { label: "Talk time", right: true }, { label: "Next step", hide: true }, { label: "When", hide: true }]}>
              {mine.map((c) => (
                <tr key={c.id}>
                  <td className={td}><Student href={`/leads/${c.lead_id}`} name={c.full_name} small={c.programme ?? undefined} /></td>
                  <td className={td}>{c.mood ? <Chip tone={MOOD_TONE[c.mood] ?? "off"}>{c.mood}</Chip> : OUTCOME_NAME[c.outcome ?? ""] ?? c.outcome}</td>
                  <td className={`${td} whitespace-nowrap text-right tabular-nums`}>{c.seconds != null ? talkTime(c.seconds) : ""}</td>
                  <td className={tdHide}>{c.next_step}</td><td className={`${tdHide} whitespace-nowrap text-cx-text-2`}>{when(c.at)}</td>
                </tr>))}
            </Table>)}
        </Section>
      </div>
      {!mine.length && !next.length && <p className="mt-4 text-center text-[13.5px]"><Link href="/leads/new" className="text-cx-link">Add an enquiry</Link></p>}
    </div>
  );
}
