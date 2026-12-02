import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { istShort } from "@/lib/drive";
import { Section } from "@/components/ui";

// "What needs me today" on Home: counts that open the filtered list. One database call each (plc.office_today / plc.my_today,
// both read through the person's own rights).

type Office = { corrections: number; resumes: number; jobs_pending: number; answers_overdue: number; offers_waiting: number;
  rounds_today: { drive: number; round: number; name: string; mode: string; starts_at: string; company: string }[];
  closing_soon: { drive: number; title: string; deadline: string }[] };

function Line({ href, n, children }: { href: string; n: number; children: React.ReactNode }) {
  return (
    <li><Link href={href} className="flex min-h-11 items-center justify-between gap-3 px-5 py-2.5 text-[14px] text-cx-text hover:bg-cx-raised">
      <span>{children}</span><span className="tabular-nums font-semibold">{n}</span></Link></li>
  );
}

export async function OfficeToday({ ctx }: { ctx: Ctx }) {
  const { data } = await loose(ctx.db).rpc("office_today", { p_org: ctx.org.id });
  const t = data as Office | null;
  if (!t) return null;
  const checks = t.corrections + t.resumes;
  const any = checks + t.jobs_pending + t.offers_waiting + t.rounds_today.length + t.closing_soon.length > 0;
  return (
    <Section title="Needs you today" flush>
      {any ? (
        <ul className="divide-y divide-cx-line">
          {t.rounds_today.map((r) => (
            <li key={r.round}><Link href={`/office/drives/${r.drive}#round-${r.round}`} className="flex min-h-11 items-center justify-between gap-3 px-5 py-2.5 text-[14px] text-cx-text hover:bg-cx-raised">
              <span>Round today: {r.company} · {r.name}</span><span className="text-[13px] text-cx-muted">{istShort(r.starts_at)}</span></Link></li>
          ))}
          {checks > 0 && <Line href="/office/students/review" n={checks}>Checks waiting (resumes, corrections, documents)</Line>}
          {t.jobs_pending > 0 && <Line href="/office/jobs?status=pending" n={t.jobs_pending}>Jobs sent by recruiters, waiting for approval</Line>}
          {t.offers_waiting > 0 && <Line href="/office/offers?status=issued" n={t.offers_waiting}>Offers waiting for the student{t.answers_overdue ? ` (${t.answers_overdue} past the answer date)` : ""}</Line>}
          {t.closing_soon.map((d) => (
            <li key={d.drive}><Link href={`/office/drives/${d.drive}`} className="flex min-h-11 items-center justify-between gap-3 px-5 py-2.5 text-[14px] text-cx-text hover:bg-cx-raised">
              <span>Registration closes soon: {d.title}</span><span className="text-[13px] text-cx-muted">{istShort(d.deadline)}</span></Link></li>
          ))}
        </ul>
      ) : <p className="px-5 py-6 text-[13.5px] text-cx-muted">Nothing is waiting for you today.</p>}
    </Section>
  );
}

type Student = { can_apply: number; live: number; offers_waiting: number;
  next_round: { job: string; company: string; round: string; mode: string; at: string; venue: string | null } | null };

export async function StudentToday({ ctx }: { ctx: Ctx }) {
  const { data } = await loose(ctx.db).rpc("my_today", { p_org: ctx.org.id });
  const t = data as Student | null;
  if (!t) return null;
  const n = t.next_round;
  return (
    <Section title="What's next" flush>
      <ul className="divide-y divide-cx-line">
        {n && (
          <li><Link href="/s/applications" className="block min-h-11 px-5 py-2.5 text-[14px] text-cx-text hover:bg-cx-raised">
            <span className="font-medium">Next round: {n.round}</span> <span className="text-cx-muted">· {n.company} · {n.job}</span>
            <span className="block text-[13px] text-cx-text-2">{istShort(n.at)}{n.mode === "online" ? " · online (link on My applications)" : n.venue ? ` · ${n.venue}` : ""}</span></Link></li>
        )}
        {t.offers_waiting > 0 && <Line href="/s/offers" n={t.offers_waiting}>Offers waiting for your answer</Line>}
        <Line href="/s/drives" n={t.can_apply}>Jobs you can apply to now</Line>
        <Line href="/s/applications" n={t.live}>Applications still in progress</Line>
      </ul>
    </Section>
  );
}
