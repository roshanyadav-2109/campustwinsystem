import { requireCounsellor } from "@/lib/context";
import { aiOf } from "@/lib/ai";
import { callsOf, MOOD_TONE } from "@/lib/ai-calls";
import { talkTime } from "@/lib/channels";
import { when } from "@/lib/leads";
import { AiLocked } from "@/components/ai-offer";
import { AiButton } from "@/components/ai-parts";
import { Icon } from "@/components/icons";
import { Staff, Student } from "@/components/people";
import { Chip, Empty, PageHeader, Section } from "@/components/ui";
import { YearPicker } from "@/components/year-picker";
import { aiSummary } from "../../leads/[id]/ai-actions";

export const metadata = { title: "Call summaries" };
export const dynamic = "force-dynamic";

// Every call in a few lines: what was said, how keen the student is, what to do next. Calls without one wait below.
export default async function CallSummaries() {
  const ctx = await requireCounsellor();
  if (!(await aiOf(ctx)).features.includes("call_summary")) return <div><PageHeader title="Call summaries" /><AiLocked f="call_summary" /></div>;
  const calls = await callsOf(ctx), done = calls.filter((c) => c.summary), wait = calls.filter((c) => !c.summary && c.outcome === "connected").slice(0, 12);
  return (
    <div>
      <PageHeader title="Call summaries"><YearPicker /></PageHeader>
      {done.length ? (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {done.map((c) => (
            <li key={c.id} className="edge flex flex-col rounded-xl bg-white p-5">
              <div className="flex items-start justify-between gap-3"><Student href={`/leads/${c.lead_id}`} name={c.full_name} small={c.programme ?? undefined} />{c.mood && <Chip tone={MOOD_TONE[c.mood] ?? "off"}>{c.mood}</Chip>}</div>
              <p className="mt-4 flex-1 text-[14px] leading-6">{c.summary}</p>
              {c.next_step && <p className="mt-4 flex items-start gap-2.5 rounded-md bg-[#f2f5ff] px-3.5 py-3 text-[13.5px] font-medium"><Icon name="arrow-right" size={16} className="mt-0.5 text-cx-blue" />{c.next_step}</p>}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-cx-text-2"><span>{c.by_ai ? <span className="inline-flex items-center gap-1.5"><Icon name="sparkle" size={15} className="text-cx-blue" />AI call</span> : <Staff name={c.by_name} />}</span><span className="tabular-nums">{c.seconds != null ? talkTime(c.seconds) : ""}</span><span>{when(c.at)}</span></div>
            </li>
          ))}
        </ul>
      ) : <Section><Empty>No summaries yet</Empty></Section>}
      {wait.length > 0 && (
        <Section title="Not summed up yet" flush className="mt-4">
          <ul className="grid divide-y divide-cx-line lg:grid-cols-2 lg:gap-x-6 lg:divide-y-0">{wait.map((c) => <li key={c.id} className="flex items-center gap-3 px-5 py-2.5"><span className="min-w-0 flex-1"><Student href={`/leads/${c.lead_id}`} name={c.full_name} small={c.note ?? undefined} /></span><span className="hidden text-[12.5px] tabular-nums text-cx-text-2 sm:inline">{c.seconds != null ? talkTime(c.seconds) : ""}</span><AiButton action={aiSummary} lead={c.lead_id} item={c.id} below>Sum up</AiButton></li>)}</ul>
        </Section>
      )}
    </div>
  );
}
