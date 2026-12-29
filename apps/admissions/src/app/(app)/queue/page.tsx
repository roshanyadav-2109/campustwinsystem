import Link from "next/link";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf } from "@/lib/data";
import { STAGE_NAME, phoneText, when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, btnGhost, kpiStrip, Kpi } from "@/components/ui";
import { Interest, Staff, Student } from "@/components/people";
import { ActionMark, StageChip } from "@/components/dash/marks";
import { AiButton, AiMark } from "@/components/ai-parts";
import { aiFirst } from "../leads/[id]/ai-actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneQueue } from "@/phone/leads/queue";
import { aiHas } from "@/lib/ai";
import { AiOffer } from "@/components/ai-offer";

export const metadata = { title: "My follow-ups" };
export const dynamic = "force-dynamic";

type Q = { id: number; lead_no: string; full_name: string; phone: string | null; programme: string | null; stage: string; temperature: string | null; score: number;
  next_follow_up_at: string | null; last_contact_at: string | null; attempts: number; owner_id: string | null; bucket: "overdue" | "today" | "new" | "upcoming" };
const BUCKETS: [Q["bucket"], string][] = [["overdue", "Late"], ["today", "Today"], ["new", "Not called yet"], ["upcoming", "Next 7 days"]];

// The counsellor's day: overdue first, then today, then new enquiries never contacted, then the week ahead (adm.queue, 1041).
export default async function Queue({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const ctx = await requireCounsellor();
  const all = ctx.isHead && (await searchParams).all === "1";
  const [{ data }, people, ranked, { data: pick }] = await Promise.all([loose(ctx.db).rpc("queue", { p_org: ctx.org.id, p_all: all }), all ? peopleOf(ctx) : Promise.resolve([]), aiHas(ctx, "call_first"),
    loose(ctx.db).from("ai_pick").select("at, picks").eq("org_id", ctx.org.id).eq("user_id", ctx.userId).maybeSingle()]);
  const rows = (data ?? []) as Q[];
  const names = new Map(people.map((p) => [p.user_id, p.name]));
  const count = (b: string) => rows.filter((r) => r.bucket === b).length;
  const phone = await onPhone();
  // today's picks of this person; someone who was called since then leaves the list
  const day = (d: string) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const picks = ranked && !all && pick && day(pick.at) === day(new Date().toISOString()) ? (pick.picks as { id: number; reason: string }[]) : [];
  const first = picks.flatMap((p) => { const r = rows.find((x) => x.id === p.id && x.bucket !== "upcoming" && !(x.last_contact_at && x.last_contact_at > pick!.at)); return r ? [{ ...r, reason: p.reason }] : []; });
  const waiting = rows.some((r) => r.bucket !== "upcoming");
  return (
    <div>
      <PageHeader title={all ? "Everyone's follow-ups" : "Follow-ups"}>
        {!ranked ? <AiOffer f="call_first">Who to call first</AiOffer> : !all && waiting && <AiButton action={aiFirst} lead={0}>{first.length ? "Pick again" : "Who to call first"}</AiButton>}
        {ctx.isHead && <Link href={all ? "/queue" : "/queue?all=1"} className={btnGhost}>{all ? "Only mine" : "Everyone's"}</Link>}
      </PageHeader>
      {!phone && <div className={kpiStrip}>
        <Kpi label="Late" value={count("overdue")} ink="red" />
        <Kpi label="Today" value={count("today")} />
        <Kpi label="Not called yet" value={count("new")} ink="amber" />
        <Kpi label="Next 7 days" value={count("upcoming")} ink="violet" />
      </div>}
      <div className="space-y-4">
        {first.length > 0 && (
          <Section title={<span className="flex items-center gap-2"><span className="text-cx-blue"><AiMark size={18} /></span>Call these first</span>}>
            <ul className="grid gap-3 md:grid-cols-3">
              {first.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 rounded-lg bg-[#f2f5ff] p-3"><div className="min-w-0"><Student href={`/leads/${r.id}`} name={r.full_name} small={r.programme ?? phoneText(r.phone)} /><p className="mt-2 text-[13px] leading-5">{r.reason}</p></div>{r.phone && <a href={`tel:+${r.phone.length === 10 ? "91" + r.phone : r.phone}`} aria-label={`Call ${r.full_name}`} title="Call" className="shrink-0"><ActionMark kind="call" size={36} /></a>}</li>)}
            </ul>
          </Section>
        )}
        {phone ? <PhoneQueue rows={rows} groups={BUCKETS} /> : BUCKETS.map(([b, title]) => {
          const list = rows.filter((r) => r.bucket === b);
          if (!list.length) return null;
          return (
            <Section key={b} title={title} flush>
              <Table head={[{ label: "Name" }, { label: "Programme", hide: true }, { label: "Stage", hide: true }, { label: "Interest", hide: true }, ...(all ? [{ label: "Counsellor", hide: true }] : []), { label: b === "new" ? "Calls" : "Due" }, { label: "Score", right: true, hide: true }, { label: <span className="sr-only">Call</span>, right: true, width: "56px" }]}>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className={td}><Student href={`/leads/${r.id}`} name={r.full_name} small={phoneText(r.phone)} /></td>
                    <td className={tdHide}>{r.programme ?? <span className="text-cx-faint">Not decided</span>}</td>
                    <td className={tdHide}><StageChip stage={r.stage}>{STAGE_NAME[r.stage] ?? r.stage}</StageChip></td>
                    <td className={tdHide}><Interest value={r.temperature} /></td>
                    {all && <td className={tdHide}><Staff name={r.owner_id ? names.get(r.owner_id) ?? "Former staff" : null} /></td>}
                    <td className={`${td} sm:whitespace-nowrap ${b === "overdue" ? "text-cx-bad" : ""}`}>{b === "new" ? r.attempts : when(r.next_follow_up_at)}</td>
                    <td className={`${tdHide} text-right font-semibold tabular-nums`}>{r.score}</td>
                    <td className={`${td} text-right`}>{r.phone && <a href={`tel:+${r.phone.length === 10 ? "91" + r.phone : r.phone}`} aria-label={`Call ${r.full_name}`} title="Call"><ActionMark kind="call" size={32} /></a>}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          );
        })}
        {!rows.length && <Section><Empty action={<Link href="/leads?owner=me" className={btnGhost}>All my enquiries</Link>}>Nothing due in the next 7 days</Empty></Section>}
      </div>
    </div>
  );
}
