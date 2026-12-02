import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Kpi, kpiStrip, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSurvey, saveQuestion, deleteQuestion, setSurveyOpen, copySurvey } from "../../../engage-actions";

export const metadata = { title: "Survey" };

type Survey = { id: number; title: string; kind: string; description: string | null; audience: string; batch_year: number | null; chapter_id: number | null; anonymous: boolean; opens_at: string | null; closes_at: string | null; status: string };
type Q = { id: number; pos: number; type: string; text: string; options: string[] | null; required: boolean };
type R = { survey: { status: string }; responses: number; eligible: number; rate: number | null; suppressed: boolean;
  questions: { id: number; type: string; text: string; options: string[] | null; answered: number; avg: number | null; counts: Record<string, number> | null; texts: string[] | null }[] };

const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(0, 16) : "");

export default async function OfficeSurvey({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, org, isOfficeAdmin } = await requireOffice();
  const l = loose(db);
  const isNew = id === "new";
  const n = Number(id);
  if (!isNew && !Number.isInteger(n)) notFound();
  const [{ data: s }, { data: qs }, { data: chapters }] = await Promise.all([
    isNew ? Promise.resolve({ data: null }) : l.from("survey").select("*").eq("org_id", org.id).eq("id", n).maybeSingle(),
    isNew ? Promise.resolve({ data: [] }) : l.from("survey_question").select("id, pos, type, text, options, required").eq("survey_id", n).order("pos").order("id"),
    l.from("chapter").select("id, name").eq("org_id", org.id).eq("status", "active").order("name"),
  ]);
  if (!isNew && !s) notFound();
  const sv = s as Survey | null;
  const questions = (qs ?? []) as Q[];
  const res = !isNew ? ((await l.rpc("survey_results", { p_org: org.id, p_id: n })).data as R | null) : null;
  const locked = (res?.responses ?? 0) > 0;
  const canEdit = isOfficeAdmin;

  return (
    <div className="space-y-4">
      <PageHeader title={sv?.title ?? "New survey"} keep sub={sv ? <Status tone={sv.status === "open" ? "ok" : sv.status === "draft" ? "warn" : "off"}>{sv.status}</Status> : undefined}>
        {sv && canEdit && sv.status !== "open" && <ActionForm action={setSurveyOpen}><input type="hidden" name="id" value={sv.id} /><input type="hidden" name="do" value="open" /><Submit className={btnPrimary}>{sv.status === "closed" ? "Open again" : "Open to alumni"}</Submit></ActionForm>}
        {sv && canEdit && sv.status === "open" && <ActionForm action={setSurveyOpen}><input type="hidden" name="id" value={sv.id} /><input type="hidden" name="do" value="close" /><Submit className={btnGhost}>Close</Submit></ActionForm>}
        {sv && canEdit && <ActionForm action={copySurvey}><input type="hidden" name="id" value={sv.id} /><Submit className={btnGhost} pending="Copying">Copy as new survey</Submit></ActionForm>}
        {sv && res && res.responses > 0 && !res.suppressed && canEdit && <a href={`/api/report-export?kind=survey&id=${sv.id}`} className={btnGhost}>Download CSV</a>}
      </PageHeader>
      {canEdit && (
        <Section title="Details">
          <ActionForm action={saveSurvey} className="grid gap-3 md:grid-cols-2">
            {sv && <input type="hidden" name="id" value={sv.id} />}
            <div className="md:col-span-2"><label htmlFor="title" className={labelCls}>Title</label><input id="title" name="title" required maxLength={160} defaultValue={sv?.title} className={inputCls} /></div>
            <div className="md:col-span-2"><label htmlFor="description" className={labelCls}>Introduction</label><textarea id="description" name="description" rows={3} maxLength={2000} defaultValue={sv?.description ?? ""} className={inputCls} /></div>
            <div><label htmlFor="kind" className={labelCls}>Kind</label><select id="kind" name="kind" defaultValue={sv?.kind ?? "custom"} disabled={locked} className={inputCls}><option value="custom">Custom</option><option value="feedback">Feedback</option><option value="naac">Accreditation feedback</option><option value="tracer">Career tracer</option></select></div>
            <div><label htmlFor="audience" className={labelCls}>Who is asked</label><select id="audience" name="audience" defaultValue={sv?.audience ?? "all"} disabled={locked} className={inputCls}><option value="all">All verified alumni</option><option value="batch">One batch</option><option value="chapter">One chapter</option></select></div>
            <div><label htmlFor="batch_year" className={labelCls}>Batch (if one batch)</label><input id="batch_year" name="batch_year" inputMode="numeric" defaultValue={sv?.batch_year ?? ""} disabled={locked} className={inputCls} /></div>
            <div><label htmlFor="chapter_id" className={labelCls}>Chapter (if one chapter)</label><select id="chapter_id" name="chapter_id" defaultValue={sv?.chapter_id ?? ""} disabled={locked} className={inputCls}><option value="">-</option>{((chapters ?? []) as { id: number; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label htmlFor="opens_at" className={labelCls}>Opens (optional)</label><input id="opens_at" name="opens_at" type="datetime-local" defaultValue={local(sv?.opens_at ?? null)} className={inputCls} /></div>
            <div><label htmlFor="closes_at" className={labelCls}>Closes (optional)</label><input id="closes_at" name="closes_at" type="datetime-local" defaultValue={local(sv?.closes_at ?? null)} className={inputCls} /></div>
            <label className="flex items-center gap-2 text-[13.5px] md:col-span-2"><input type="checkbox" name="anonymous" defaultChecked={sv?.anonymous} disabled={locked} /> Anonymous: names are not stored with answers. Results and downloads stay hidden until five people have answered.</label>
            <div className="md:col-span-2"><Submit className={btnPrimary}>{sv ? "Save" : "Create and add questions"}</Submit></div>
          </ActionForm>
        </Section>
      )}
      {sv && (
        <Section title="Questions" desc={locked ? "People have answered, so questions can no longer change." : "Choice questions need one option per line."} flush>
          {questions.length ? (
            <ol className="divide-y divide-cx-line">
              {questions.map((q, i) => (
                <li key={q.id} className="flex items-start justify-between gap-3 px-5 py-3 text-[14px]">
                  <div><p className="text-cx-text">{i + 1}. {q.text}{q.required ? "" : " (optional)"}</p><p className="text-[12.5px] text-cx-muted">{q.type}{q.options && q.type !== "scale" ? `: ${q.options.join(", ")}` : ""}</p></div>
                  {canEdit && !locked && <ActionForm action={deleteQuestion}><input type="hidden" name="survey" value={sv.id} /><input type="hidden" name="id" value={q.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}
                </li>
              ))}
            </ol>
          ) : <Empty>No questions yet.</Empty>}
          {canEdit && !locked && (
            <div className="border-t border-cx-line p-5">
              <ActionForm action={saveQuestion} reset className="grid gap-3 md:grid-cols-[1fr_160px]">
                <input type="hidden" name="survey" value={sv.id} />
                <div><label htmlFor="q_text" className={labelCls}>New question</label><input id="q_text" name="text" required maxLength={300} className={inputCls} /></div>
                <div><label htmlFor="q_type" className={labelCls}>Answer type</label><select id="q_type" name="type" className={inputCls}><option value="scale">Rating 1 to 5</option><option value="choice">One choice</option><option value="multi">Several choices</option><option value="text">Free text</option><option value="number">Number</option></select></div>
                <div className="md:col-span-2"><label htmlFor="q_opts" className={labelCls}>Options (for choices, one per line)</label><textarea id="q_opts" name="options" rows={3} className={inputCls} /></div>
                <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="required" defaultChecked /> Required</label>
                <div><Submit className={btnPrimary}>Add question</Submit></div>
              </ActionForm>
            </div>
          )}
        </Section>
      )}
      {sv && res && (
        <Section title="Results">
          <div className={kpiStrip}><Kpi label="Answers" value={res.responses} /><Kpi label="Asked" value={res.eligible} /><Kpi label="Response rate" value={res.rate != null ? `${res.rate}%` : "-"} /></div>
          {res.suppressed ? <p className="text-[13.5px] text-cx-muted">This survey is anonymous and has fewer than five answers, so only the count is shown.</p> : res.questions.map((q) => (
            <div key={q.id} className="mb-5">
              <p className="text-[14px] font-medium text-cx-text">{q.text} <span className="text-[12px] font-normal text-cx-faint">({q.answered} answered{q.avg != null ? `, average ${q.avg}` : ""})</span></p>
              {q.counts && (
                <ul className="mt-2 space-y-1">
                  {Object.entries(q.counts).sort((a, b) => b[1] - a[1]).map(([k, c]) => (
                    <li key={k} className="flex items-center gap-2 text-[13px]"><span className="w-40 truncate text-cx-text-2">{k}</span>
                      <span className="h-2 rounded-sm bg-cx-text" style={{ width: `${Math.max(2, (100 * c) / Math.max(1, q.answered))}%`, maxWidth: "60%" }} /><span className="tabular-nums text-cx-muted">{c}</span></li>
                  ))}
                </ul>
              )}
              {q.texts && <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] text-cx-text-2">{q.texts.slice(0, 50).map((t, i) => <li key={i}>{t}</li>)}</ul>}
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
