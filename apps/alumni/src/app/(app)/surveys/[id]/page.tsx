import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, btnPrimary, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { respondSurvey } from "../../engage-actions";

export const metadata = { title: "Survey" };

type Q = { id: number; type: "scale" | "choice" | "multi" | "text" | "number"; text: string; options: string[] | null; required: boolean };

export default async function SurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, org } = await requireSetUp();
  const n = Number(id);
  if (!Number.isInteger(n)) notFound();
  const { data: s } = await loose(db).rpc("survey_get", { p_org: org.id, p_id: n });
  if (!s) notFound();
  const qs = s.questions as Q[];
  return (
    <div className="max-w-2xl">
      <PageHeader title={s.title} sub={s.anonymous ? "Anonymous: your name is not stored with your answers." : "Your name is kept with your answers."} />
      {s.description && <p className="mb-4 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{s.description}</p>}
      {s.done ? <Status tone="ok">You have answered this survey. Thank you.</Status>
        : !s.live ? <Status tone="off">This survey is not open.</Status> : (
        <Section>
          <ActionForm action={respondSurvey} className="space-y-6">
            <input type="hidden" name="id" value={s.id} />
            {qs.map((q, i) => (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-[14px] font-medium text-cx-text">{i + 1}. {q.text}{q.required ? "" : " (optional)"}</legend>
                {q.type === "scale" && (
                  <div className="flex flex-wrap gap-2">{(q.options ?? ["1", "2", "3", "4", "5"]).map((o) => (
                    <label key={o} className="flex cursor-pointer items-center gap-1.5 rounded-md border border-cx-line px-3 py-1.5 text-[13.5px]"><input type="radio" name={`q_${q.id}`} value={o} required={q.required} /> {o}</label>))}
                    <span className="self-center text-[12px] text-cx-faint">1 = poor, 5 = excellent</span></div>
                )}
                {q.type === "choice" && (q.options ?? []).map((o) => <label key={o} className="flex items-center gap-2 text-[14px]"><input type="radio" name={`q_${q.id}`} value={o} required={q.required} /> {o}</label>)}
                {q.type === "multi" && (q.options ?? []).map((o) => <label key={o} className="flex items-center gap-2 text-[14px]"><input type="checkbox" name={`m_${q.id}`} value={o} /> {o}</label>)}
                {q.type === "text" && <textarea name={`q_${q.id}`} rows={3} maxLength={2000} required={q.required} className={inputCls} />}
                {q.type === "number" && <input name={`q_${q.id}`} inputMode="decimal" required={q.required} className={`${inputCls} max-w-[180px]`} />}
              </fieldset>
            ))}
            <Submit className={btnPrimary} pending="Sending">Send answers</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
