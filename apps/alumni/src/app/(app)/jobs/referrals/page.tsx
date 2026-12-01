import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnQuiet, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideReferral, withdrawReferral } from "../actions";

export const metadata = { title: "Referrals" };
type R = { id: number; job_title: string; company: string; asker: string; asker_batch: number | null; message: string; status: string; response: string | null; created_at: string };
const tone = (s: string) => (s === "accepted" ? "ok" : s === "declined" ? "bad" : s === "withdrawn" ? "off" : "warn") as "ok" | "bad" | "off" | "warn";

export default async function ReferralsPage() {
  const { db, org, memberId } = await requireSetUp();
  const L = loose(db);
  const [inbox, sent] = await Promise.all([L.rpc("referral_list", { p_org: org.id, p_mine: false }), memberId ? L.rpc("referral_list", { p_org: org.id, p_mine: true }) : Promise.resolve({ data: [] })]);
  const got = (inbox.data ?? []) as R[]; const mine = (sent.data ?? []) as R[];
  return (
    <div className="space-y-4">
      <PageHeader title="Referrals" sub="Asking for, and giving, an introduction. Nothing here promises a job."><Link href="/jobs" className={btnGhost}>Back to jobs</Link></PageHeader>
      <Section title="Asked of you" flush>
        {got.length ? <ul className="divide-y divide-cx-line">{got.map((r) => (
          <li key={r.id} className="px-5 py-4">
            <p className="text-[14.5px] text-cx-text"><span className="font-medium">{r.asker}</span>{r.asker_batch ? ` (${r.asker_batch})` : ""} for {r.job_title} at {r.company} <span className="ml-2 text-[12.5px] text-cx-muted">{fmtWhen(r.created_at)}</span></p>
            <p className="mt-1 whitespace-pre-line text-[14px] text-cx-text-2">{r.message}</p>
            {r.status === "pending" ? (
              <ActionForm action={decideReferral} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={r.id} />
                <input name="response" maxLength={500} placeholder="A note back (optional)" className={`${inputCls} w-64`} />
                <button name="accept" value="1" className={btnPrimary}>Accept</button><button name="accept" value="0" className={btnGhost}>Decline</button>
              </ActionForm>
            ) : <p className="mt-2"><Status tone={tone(r.status)}>{r.status === "accepted" ? "You accepted" : r.status === "declined" ? "You declined" : "Withdrawn"}</Status></p>}
          </li>))}</ul> : <Empty>Nobody has asked you for a referral.</Empty>}
      </Section>
      {memberId && (
        <Section title="Your requests" flush>
          {mine.length ? <ul className="divide-y divide-cx-line">{mine.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div><p className="text-[14.5px] text-cx-text">{r.job_title} at {r.company}</p>{r.response && <p className="text-[13.5px] text-cx-text-2">Reply: {r.response}</p>}</div>
              <div className="flex items-center gap-3"><Status tone={tone(r.status)}>{r.status === "pending" ? "Waiting" : r.status === "accepted" ? "Accepted" : r.status === "declined" ? "Declined" : "Withdrawn"}</Status>
                {r.status === "pending" && <ActionForm action={withdrawReferral}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="…">Withdraw</Submit></ActionForm>}</div>
            </li>))}</ul> : <Empty>You have not asked for a referral.</Empty>}
        </Section>
      )}
    </div>
  );
}
