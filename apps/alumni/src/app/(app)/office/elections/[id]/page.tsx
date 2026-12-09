import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveElection, saveElectionPost, deleteElectionPost, publishElection, nominate, decideNomination, finaliseElection } from "../../../engage-actions";

export const metadata = { title: "Manage election" };

type Cand = { id: number; member_id: number; name: string; status: string; statement: string | null; reason: string | null };
type Post = { id: number; title: string; seats: number; candidates: Cand[] };
type Audit = { voted: number; ballots_consistent: boolean; voters: { name: string; batch_year: number | null; voted_on: string }[] | null };
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(0, 16) : "");

export default async function ManageElection({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireSetUp();
  if (!ctx.isOfficeAdmin && !ctx.hasAny(["chapter_admin"])) redirect("/home");
  const { db, org } = ctx;
  const l = loose(db);
  const isNew = id === "new";
  const n = Number(id);
  if (!isNew && !Number.isInteger(n)) notFound();
  const [{ data: e }, { data: chapters }] = await Promise.all([
    isNew ? Promise.resolve({ data: null }) : l.rpc("election_get", { p_org: org.id, p_id: n }),
    l.from("chapter").select("id, name").eq("org_id", org.id).eq("status", "active").order("name"),
  ]);
  if (!isNew && (!e || !e.can_manage)) notFound();
  const draft = !e || e.status === "draft";
  const posts = (e?.posts ?? []) as Post[];
  const audit = e && e.phase !== "draft" && e.phase !== "cancelled" ? ((await l.rpc("election_audit", { p_org: org.id, p_id: n })).data as Audit | null) : null;
  const res = e?.phase === "closed" ? (await l.rpc("election_results", { p_org: org.id, p_id: n })).data : null;
  const tied = (res?.posts ?? []).some((p: { tie: boolean }) => p.tie);

  return (
    <div className="space-y-4">
      <PageHeader title={e?.title ?? "New election"} keep sub={e ? <><Status tone={e.phase === "voting" || e.phase === "nominations" ? "ok" : "off"}>{e.phase}</Status> · <Link href={`/elections/${e.id}`} className={linkCls}>Alumni view</Link></> : undefined}>
        {e && e.status === "draft" && posts.length > 0 && <ActionForm action={publishElection}><input type="hidden" name="id" value={e.id} /><Submit className={btnPrimary}>Publish and notify voters</Submit></ActionForm>}
        {e && e.status === "published" && e.phase !== "closed" && <ActionForm action={publishElection}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="do" value="cancel" /><Submit className={btnGhost}>Cancel the election</Submit></ActionForm>}
      </PageHeader>

      {draft ? (
        <Section title="Details">
          <ActionForm action={saveElection} className="grid gap-3 md:grid-cols-2">
            {e && <input type="hidden" name="id" value={e.id} />}
            <div className="md:col-span-2"><label htmlFor="title" className={labelCls}>Title</label><input id="title" name="title" required maxLength={160} defaultValue={e?.title} className={inputCls} /></div>
            <div className="md:col-span-2"><label htmlFor="description" className={labelCls}>About this election</label><textarea id="description" name="description" rows={3} maxLength={2000} defaultValue={e?.description ?? ""} className={inputCls} /></div>
            {!e && <div><label htmlFor="body" className={labelCls}>For</label><select id="body" name="body" className={inputCls}><option value="association">The alumni association</option><option value="chapter">One chapter</option></select></div>}
            {!e && <div><label htmlFor="chapter_id" className={labelCls}>Chapter (if one chapter)</label><select id="chapter_id" name="chapter_id" className={inputCls}><option value="">-</option>{((chapters ?? []) as { id: number; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
            <div><label htmlFor="electorate" className={labelCls}>Who may vote and stand</label><select id="electorate" name="electorate" defaultValue={e?.electorate ?? "all_verified"} className={inputCls}><option value="all_verified">All verified alumni</option><option value="paid_members">Paid association members only</option></select></div>
            <span />
            <div><label htmlFor="nom_opens" className={labelCls}>Nominations open</label><input id="nom_opens" name="nom_opens" type="datetime-local" required defaultValue={local(e?.nom_opens ?? null)} className={inputCls} /></div>
            <div><label htmlFor="nom_closes" className={labelCls}>Nominations close</label><input id="nom_closes" name="nom_closes" type="datetime-local" required defaultValue={local(e?.nom_closes ?? null)} className={inputCls} /></div>
            <div><label htmlFor="vote_opens" className={labelCls}>Voting opens</label><input id="vote_opens" name="vote_opens" type="datetime-local" required defaultValue={local(e?.vote_opens ?? null)} className={inputCls} /></div>
            <div><label htmlFor="vote_closes" className={labelCls}>Voting closes</label><input id="vote_closes" name="vote_closes" type="datetime-local" required defaultValue={local(e?.vote_closes ?? null)} className={inputCls} /></div>
            <div className="md:col-span-2"><Submit className={btnPrimary}>{e ? "Save" : "Create and add posts"}</Submit></div>
          </ActionForm>
        </Section>
      ) : e && <p className="text-[13px] text-cx-muted">Nominations {fmtWhen(e.nom_opens)} to {fmtWhen(e.nom_closes)}. Voting {fmtWhen(e.vote_opens)} to {fmtWhen(e.vote_closes)}. Voters: {e.electorate === "paid_members" ? "paid association members" : "all verified alumni"}.</p>}

      {e && (
        <Section title="Posts and candidates" desc={draft ? "Add the posts first (president, secretary, treasurer, members). Once published, posts are fixed." : undefined} flush>
          {posts.map((p) => (
            <div key={p.id} className="border-b border-cx-line px-5 py-4">
              <div className="flex items-center justify-between"><p className="text-[14.5px] font-semibold text-cx-text">{p.title} <span className="text-[12.5px] font-normal text-cx-muted">{p.seats} seat(s)</span></p>
                {draft && <ActionForm action={deleteElectionPost}><input type="hidden" name="election" value={e.id} /><input type="hidden" name="id" value={p.id} /><Submit className={btnQuiet}>Remove post</Submit></ActionForm>}</div>
              {p.candidates.length ? (
                <ul className="mt-2 space-y-2">
                  {p.candidates.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px] text-cx-text-2">
                      <span>{c.name} <Status tone={c.status === "accepted" ? "ok" : c.status === "pending" ? "warn" : "off"}>{c.status}</Status>{c.statement ? ` · ${c.statement}` : ""}</span>
                      {(e.phase === "upcoming" || e.phase === "nominations" || e.phase === "between") && (
                        <span className="flex items-center gap-2">
                          {c.status !== "accepted" && <ActionForm action={decideNomination}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="accept" /><Submit className={btnGhost}>Accept</Submit></ActionForm>}
                          {c.status !== "rejected" && <ActionForm action={decideNomination} className="flex items-center gap-1"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="reject" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required placeholder="Reason" className="w-36 rounded-md border border-cx-line px-2 py-1 text-[13px]" /></label><Submit className={btnQuiet}>Reject</Submit></ActionForm>}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-1 text-[13px] text-cx-muted">No candidates yet.</p>}
              {e.status === "published" && (e.phase === "upcoming" || e.phase === "nominations" || e.phase === "between") && (
                <ActionForm action={nominate} reset className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="election" value={e.id} /><input type="hidden" name="post" value={p.id} />
                  <div><label htmlFor={`m${p.id}`} className={labelCls}>Add a candidate (alumnus number)</label><input id={`m${p.id}`} name="member" required inputMode="numeric" className={`${inputCls} w-36`} /></div>
                  <Submit className={btnGhost}>Add</Submit>
                </ActionForm>
              )}
            </div>
          ))}
          {draft && (
            <div className="p-5">
              <ActionForm action={saveElectionPost} reset className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="election" value={e.id} />
                <div><label htmlFor="pt" className={labelCls}>Post</label><input id="pt" name="title" required maxLength={80} placeholder="President" className={inputCls} /></div>
                <div><label htmlFor="ps" className={labelCls}>Seats</label><input id="ps" name="seats" type="number" min={1} max={20} defaultValue={1} className={`${inputCls} w-20`} /></div>
                <Submit className={btnPrimary}>Add post</Submit>
              </ActionForm>
            </div>
          )}
          {!posts.length && !draft && <Empty>No posts.</Empty>}
        </Section>
      )}

      {audit && (
        <Section title="Audit" keep desc="Turnout and who voted. Choices are never shown here, and ballots cannot be tied to voters.">
          <div className={kpiStrip}><Kpi label="Votes cast" value={audit.voted} /><Kpi label="Ballot count matches voters" value={audit.ballots_consistent ? "Yes" : "No"} /></div>
          {audit.voters ? <p className="text-[13px] text-cx-text-2">Voted: {audit.voters.map((v) => v.name).join(", ") || "nobody"}.</p> : <p className="text-[13px] text-cx-muted">The list of voters is shown after voting closes.</p>}
        </Section>
      )}

      {e?.phase === "closed" && res && (
        <Section title="Results">
          {res.posts.map((p: { id: number; title: string; tie: boolean; abstained: number; candidates: { nomination_id: number; name: string; votes: number; elected: boolean; tied: boolean }[] }) => (
            <div key={p.id} className="mb-3"><p className="text-[14px] font-semibold text-cx-text">{p.title}</p>
              <ul>{p.candidates.map((c) => <li key={c.nomination_id} className="flex justify-between text-[13.5px] text-cx-text-2"><span>{c.name} {c.elected && <Status tone="ok">elected</Status>}{c.tied && <Status tone="warn">tied</Status>}</span><span className="tabular-nums">{c.votes}</span></li>)}</ul>
              <p className="text-[12.5px] text-cx-muted">{p.abstained} abstained.{p.tie ? " Tied at the cut-off: add the winner to the committee by hand." : ""}</p></div>
          ))}
          {!e.finalised ? (
            <ActionForm action={finaliseElection} className="mt-2 flex items-end gap-2"><input type="hidden" name="id" value={e.id} />
              <div><label htmlFor="yrs" className={labelCls}>Term (years)</label><input id="yrs" name="years" type="number" min={1} max={10} defaultValue={2} className={`${inputCls} w-24`} /></div>
              <Submit className={btnPrimary}>Put the winners on the committee</Submit></ActionForm>
          ) : <p className="text-[13px] text-cx-muted">The winners are on the <Link href="/office/committee" className={linkCls}>committee roster</Link>.{tied ? " Settle tied posts there." : ""}</p>}
        </Section>
      )}
    </div>
  );
}
