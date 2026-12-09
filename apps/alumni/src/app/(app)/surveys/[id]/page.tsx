import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, btnPrimary, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { respondSurvey } from "../../engage-actions";

export const metadata = { title: "Survey" };

// Every answer is a large tappable row (44px on phones); the picked one is outlined.
const rowCls = "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-cx-line px-3 py-2 text-[14.5px] has-[:checked]:border-cx-text has-[:checked]:bg-cx-raised sm:min-h-9";
const boxCls = "h-5 w-5 shrink-0 accent-cx-text sm:h-4 sm:w-4";
const scaleCls = "flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-md border border-cx-line px-3 text-[15px] has-[:checked]:border-cx-text has-[:checked]:bg-cx-text has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cx-text sm:h-9 sm:min-w-9";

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
      <PageHeader title={s.title} keep sub={s.anonymous ? "Anonymous: your name is not stored with your answers." : "Your name is kept with your answers."} />
      {s.description && <p className="mb-4 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{s.description}</p>}
      {s.done ? <Status tone="ok">You have answered this survey.</Status>
        : !s.live ? <Status tone="off">This survey is not open.</Status> : (
        <Section>
          <ActionForm action={respondSurvey} className="space-y-6">
            <input type="hidden" name="id" value={s.id} />
            {qs.map((q, i) => (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-[14px] font-medium text-cx-text">{i + 1}. {q.text}{q.required ? <span className="text-cx-bad" aria-hidden="true"> *</span> : " (optional)"}</legend>
                {q.type === "scale" && (
                  <div className="flex flex-wrap gap-2">{(q.options ?? ["1", "2", "3", "4", "5"]).map((o) => (
                    <label key={o} className={`${scaleCls}`}><input type="radio" name={`q_${q.id}`} value={o} required={q.required} className="sr-only" /> {o}</label>))}
                    <span className="w-full text-[12px] text-cx-faint">1 = poor, 5 = excellent</span></div>
                )}
                {q.type === "choice" && (q.options ?? []).map((o) => <label key={o} className={rowCls}><input type="radio" name={`q_${q.id}`} value={o} required={q.required} className={boxCls} /> {o}</label>)}
                {q.type === "multi" && (q.options ?? []).map((o) => <label key={o} className={rowCls}><input type="checkbox" name={`m_${q.id}`} value={o} className={boxCls} /> {o}</label>)}
                {q.type === "text" && <textarea name={`q_${q.id}`} rows={3} maxLength={2000} required={q.required} className={inputCls} />}
                {q.type === "number" && <input name={`q_${q.id}`} inputMode="decimal" required={q.required} className={`${inputCls} max-w-[180px]`} />}
              </fieldset>
            ))}
            <Submit className={`${btnPrimary} w-full sm:w-auto`} pending="Sending">Send answers</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
