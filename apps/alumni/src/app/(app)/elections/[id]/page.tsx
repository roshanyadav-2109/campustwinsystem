import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Status, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { nominate, withdrawNomination, castVote } from "../../engage-actions";

export const metadata = { title: "Election" };

type Cand = { id: number; member_id: number; name: string; batch_year: number | null; statement: string | null; status: string; reason: string | null; mine: boolean };
type Post = { id: number; title: string; seats: number; candidates: Cand[] };
type Res = { voted: number; eligible: number; turnout_pct: number | null; finalised: boolean; posts: { id: number; title: string; seats: number; abstained: number; tie: boolean; candidates: { nomination_id: number; name: string; votes: number; elected: boolean; tied: boolean }[] }[] };

export default async function Election({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, org } = await requireSetUp();
  const n = Number(id);
  if (!Number.isInteger(n)) notFound();
  const l = loose(db);
  const { data: e } = await l.rpc("election_get", { p_org: org.id, p_id: n });
  if (!e) notFound();
  const posts = e.posts as Post[];
  const res = e.phase === "closed" ? ((await l.rpc("election_results", { p_org: org.id, p_id: n })).data as Res | null) : null;

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title={e.title} keep sub={<><Status tone={e.phase === "voting" || e.phase === "nominations" ? "ok" : "off"}>{e.phase}</Status> · <Link href="/elections" className={linkCls}>All elections</Link></>}>
        {e.can_manage && <Link href={`/office/elections/${e.id}`} className={btnGhost}>Manage</Link>}
      </PageHeader>
      {e.description && <p className="whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{e.description}</p>}
      <p className="text-[13px] text-cx-muted">Nominations {fmtWhen(e.nom_opens)} to {fmtWhen(e.nom_closes)}. Voting {fmtWhen(e.vote_opens)} to {fmtWhen(e.vote_closes)}. Who may vote: {e.electorate === "paid_members" ? "paid association members" : "all verified alumni"}{e.body === "chapter" ? " of the chapter" : ""}.</p>

      {e.phase === "voting" && e.eligible && !e.voted && (
        <Section title="Cast your vote" keep desc="Answer every post, or choose Abstain. Your vote cannot be changed, and it is stored apart from your name so nobody can link them.">
          <ActionForm action={castVote} className="space-y-5">
            <input type="hidden" name="id" value={e.id} />
            {posts.map((p) => {
              const cands = p.candidates.filter((c) => c.status === "accepted");
              return (
                <fieldset key={p.id} className="space-y-1.5">
                  <legend className="text-[14.5px] font-semibold text-cx-text">{p.title}{p.seats > 1 ? ` (up to ${p.seats})` : ""}</legend>
                  {cands.map((c) => (
                    <label key={c.id} className="flex items-start gap-2 text-[14px]">
                      <input type={p.seats > 1 ? "checkbox" : "radio"} name={`post_${p.id}`} value={c.id} className="mt-1" />
                      <span>{c.name}{c.batch_year ? ` (${c.batch_year})` : ""}{c.statement && <span className="block text-[12.5px] text-cx-muted">{c.statement}</span>}</span>
                    </label>
                  ))}
                  {p.seats === 1 && <label className="flex items-center gap-2 text-[14px] text-cx-muted"><input type="radio" name={`post_${p.id}`} value="abstain" defaultChecked /> Abstain</label>}
                  {p.seats > 1 && <input type="hidden" name={`post_${p.id}`} value="abstain" />}
                </fieldset>
              );
            })}
            <Submit className={btnPrimary} pending="Recording">Submit my vote</Submit>
          </ActionForm>
        </Section>
      )}
      {e.phase === "voting" && e.voted && <Status tone="ok">You have voted. Results appear when voting closes.</Status>}
      {e.phase === "voting" && !e.eligible && <Status tone="off">You are not on the voters&apos; list for this election.</Status>}

      {!res && (
        <Section title="Candidates" flush>
          {posts.map((p) => (
            <div key={p.id} className="border-b border-cx-line px-5 py-4 last:border-0">
              <p className="text-[14.5px] font-semibold text-cx-text">{p.title}{p.seats > 1 ? ` (${p.seats} seats)` : ""}</p>
              {p.candidates.length ? (
                <ul className="mt-1 space-y-1.5">
                  {p.candidates.map((c) => (
                    <li key={c.id} className="text-[14px] text-cx-text-2">{c.name}{c.batch_year ? ` (${c.batch_year})` : ""}{c.status !== "accepted" ? <span className="ml-2 text-[12px] text-cx-faint">{c.status}{c.reason ? `: ${c.reason}` : ""}</span> : null}
                      {c.statement && <span className="block text-[12.5px] text-cx-muted">{c.statement}</span>}
                      {c.mine && (e.phase === "nominations" || e.phase === "between" || e.phase === "upcoming") && c.status !== "withdrawn" && <ActionForm action={withdrawNomination} className="inline"><input type="hidden" name="id" value={c.id} /><Submit className="ml-2 text-[12.5px] text-cx-muted underline">Withdraw</Submit></ActionForm>}</li>
                  ))}
                </ul>
              ) : <p className="text-[13px] text-cx-muted">No candidates yet.</p>}
              {e.phase === "nominations" && e.eligible && !p.candidates.some((c) => c.mine && c.status !== "withdrawn" && c.status !== "rejected") && (
                <ActionForm action={nominate} reset className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="election" value={e.id} /><input type="hidden" name="post" value={p.id} />
                  <div className="min-w-[220px] flex-1"><label htmlFor={`s${p.id}`} className={labelCls}>Stand for this post: a few words for voters</label><input id={`s${p.id}`} name="statement" maxLength={800} className={inputCls} /></div>
                  <Submit className={btnGhost}>Put my name forward</Submit>
                </ActionForm>
              )}
            </div>
          ))}
        </Section>
      )}

      {res && (
        <Section title="Results" desc={`${res.voted} of ${res.eligible} eligible alumni voted${res.turnout_pct != null ? ` (${res.turnout_pct}%)` : ""}.${res.finalised ? " The committee has been updated." : ""}`} flush>
          {res.posts.map((p) => (
            <div key={p.id} className="border-b border-cx-line px-5 py-4 last:border-0">
              <p className="text-[14.5px] font-semibold text-cx-text">{p.title}</p>
              <ul className="mt-1 space-y-1">{p.candidates.map((c) => <li key={c.nomination_id} className="flex justify-between text-[14px] text-cx-text-2"><span>{c.name} {c.elected && <Status tone="ok">elected</Status>}{c.tied && <Status tone="warn">tied</Status>}</span><span className="tabular-nums">{c.votes}</span></li>)}</ul>
              <p className="mt-1 text-[12.5px] text-cx-muted">{p.abstained} abstained.{p.tie ? " Tied at the cut-off: the office will settle it." : ""}</p>
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
