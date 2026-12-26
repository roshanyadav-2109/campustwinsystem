import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { fmtDate } from "@/lib/format";

export type Feedback = { rating: number; strengths: string | null; gaps: string | null; from_company: boolean; on: string } | null;
const RATING = ["Poor", "Below average", "Average", "Good", "Very good"];

// The company's view of the batch after a drive (1104), shared by the recruiter portal and the placement office.
export function DriveFeedback({ drive, value, save, editable }: { drive: number; value: Feedback; save: (s: ActionResult, f: FormData) => Promise<ActionResult>; editable: boolean }) {
  if (!editable && !value) return null;
  return (
    <Section title="Feedback on the students">
      {value && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[13.5px]">
          <div><dt className="text-[12px] text-cx-muted">Overall</dt><dd className="text-cx-text">{RATING[value.rating - 1]}</dd></div>
          <div><dt className="text-[12px] text-cx-muted">Written by</dt><dd className="text-cx-text">{value.from_company ? "The company" : "Placement office"}</dd></div>
          <div><dt className="text-[12px] text-cx-muted">Updated</dt><dd className="text-cx-text">{fmtDate(value.on)}</dd></div>
          {value.strengths && <div className="basis-full"><dt className="text-[12px] text-cx-muted">Did well</dt><dd className="whitespace-pre-line text-cx-text">{value.strengths}</dd></div>}
          {value.gaps && <div className="basis-full"><dt className="text-[12px] text-cx-muted">Needs work</dt><dd className="whitespace-pre-line text-cx-text">{value.gaps}</dd></div>}
        </dl>
      )}
      {editable && (
        <ActionForm key={value?.on ?? "new"} action={save} className={`grid gap-3 sm:grid-cols-2${value ? " mt-4" : ""}`}>
          <input type="hidden" name="drive" value={drive} />
          <div className="sm:col-span-2"><label htmlFor="rating" className={labelCls}>Overall *</label>
            <select id="rating" name="rating" required defaultValue={value?.rating ?? ""} className={`${inputCls} sm:max-w-64`}>
              <option value="" disabled>Choose</option>{RATING.map((r, i) => <option key={r} value={i + 1}>{r}</option>)}
            </select></div>
          <div><label htmlFor="strengths" className={labelCls}>Did well</label><textarea id="strengths" name="strengths" rows={3} maxLength={2000} defaultValue={value?.strengths ?? ""} className={inputCls} /></div>
          <div><label htmlFor="gaps" className={labelCls}>Needs work</label><textarea id="gaps" name="gaps" rows={3} maxLength={2000} defaultValue={value?.gaps ?? ""} className={inputCls} /></div>
          <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Save feedback</Submit></div>
        </ActionForm>
      )}
    </Section>
  );
}
