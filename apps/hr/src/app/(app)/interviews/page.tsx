import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { INTERVIEW_KINDS, INTERVIEW_MODES, RECOMMENDATIONS, fmtDateTime } from "@/lib/recruit";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { submitFeedback } from "../recruitment/actions";

export const metadata = { title: "My interviews" };

type Iv = { id: number; application_id: number; kind: string; round_name: string | null; scheduled_at: string; duration_min: number; mode: string; venue: string | null; status: string; meet_url: string | null; meet_provider: string | null };

// The interviews the signed-in person sits on, and their own score for each. A panel member
// sees only these candidates, and nobody else's scores.
export default async function MyInterviews() {
  const ctx = await getCtx();
  if (!ctx.employeeId) redirect("/home");
  const db = loose(ctx.db);
  const { data: panel } = await db.from("interview_panel").select("*").eq("employee_id", ctx.employeeId);
  const mine = new Map<number, { score: number | null; recommendation: string | null; comments: string | null; submitted_at: string | null }>(
    (panel ?? []).map((p: { interview_id: number; score: number | null; recommendation: string | null; comments: string | null; submitted_at: string | null }) => [p.interview_id, p]));
  const ids = [...mine.keys()];
  const { data: ivs } = ids.length ? await db.from("interview").select("*").in("id", ids).order("scheduled_at", { ascending: false }).limit(100) : { data: [] };
  const rows = (ivs ?? []) as Iv[];
  const appIds = [...new Set(rows.map((r) => r.application_id))];
  const { data: apps } = appIds.length ? await db.from("application").select("id, applicant_id, opening_id").in("id", appIds) : { data: [] };
  const apIds = [...new Set(((apps ?? []) as { applicant_id: number }[]).map((a) => a.applicant_id))];
  const { data: people } = apIds.length ? await db.from("applicant").select("id, full_name").in("id", apIds) : { data: [] };
  const { data: openings } = await db.from("opening").select("id, title").limit(200);
  const name = new Map<number, string>((people ?? []).map((p: { id: number; full_name: string }) => [p.id, p.full_name]));
  const post = new Map<number, string>((openings ?? []).map((o: { id: number; title: string }) => [o.id, o.title]));
  const appInfo = new Map<number, { who: string; post: string }>(((apps ?? []) as { id: number; applicant_id: number; opening_id: number }[]).map((a) => [a.id, { who: name.get(a.applicant_id) ?? "Candidate", post: post.get(a.opening_id) ?? "" }]));

  return (
    <div className="max-w-[820px]">
      <PageHeader title="My interviews" sub="Interviews you are on the panel for. You see only these candidates and your own score." />
      {rows.length ? (
        <div className="space-y-4">
          {rows.map((i) => {
            const m = mine.get(i.id);
            const info = appInfo.get(i.application_id);
            return (
              <Section key={i.id} title={info?.who ?? "Candidate"} desc={`${info?.post ?? ""} · ${INTERVIEW_KINDS.find(([k]) => k === i.kind)?.[1]}${i.round_name ? `: ${i.round_name}` : ""} · ${fmtDateTime(i.scheduled_at)} · ${INTERVIEW_MODES.find(([k]) => k === i.mode)?.[1]}${i.venue ? `, ${i.venue}` : ""}`}
                right={<><Status tone={m?.submitted_at ? "ok" : i.status === "cancelled" ? "off" : "warn"}>{m?.submitted_at ? "Scored" : i.status === "cancelled" ? "Cancelled" : "To score"}</Status>
                  <Link href={`/recruitment/applications/${i.application_id}`} className={btnGhost}>Candidate</Link></>}>
                {i.status !== "cancelled" && i.meet_url && <p className="mb-3 text-[13.5px]"><a href={i.meet_url} target="_blank" rel="noopener noreferrer" className="text-cx-link hover:underline">Join the video meeting ({i.meet_provider === "google" ? "Google Meet" : i.meet_provider === "teams" ? "Microsoft Teams" : "link"})</a></p>}
                {i.status === "cancelled" ? <p className="text-[13.5px] text-cx-muted">This interview was cancelled.</p> : (
                  <ActionForm action={submitFeedback} className="space-y-3">
                    <input type="hidden" name="interview_id" value={i.id} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div><label htmlFor={`sc-${i.id}`} className={labelCls}>Score (0 to 10)</label>
                        <input id={`sc-${i.id}`} name="score" type="number" min={0} max={10} step="0.5" required defaultValue={m?.score ?? ""} className={inputCls} /></div>
                      <div><label htmlFor={`rc-${i.id}`} className={labelCls}>Recommendation</label>
                        <select id={`rc-${i.id}`} name="recommendation" required defaultValue={m?.recommendation ?? ""} className={inputCls}>
                          <option value="" disabled>Choose</option>{RECOMMENDATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select></div>
                    </div>
                    <div><label htmlFor={`cm-${i.id}`} className={labelCls}>Comments</label><textarea id={`cm-${i.id}`} name="comments" rows={3} maxLength={2000} defaultValue={m?.comments ?? ""} className={inputCls} /></div>
                    <Submit className={btnPrimary}>{m?.submitted_at ? "Update my score" : "Submit my score"}</Submit>
                  </ActionForm>
                )}
              </Section>
            );
          })}
        </div>
      ) : <Section><Empty>You are not on any interview panel.</Empty></Section>}
    </div>
  );
}
