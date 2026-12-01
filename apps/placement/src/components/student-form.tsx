import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { FIELD_LABEL, GENDERS, type StudentRow } from "@/lib/student";

// Add or edit a student's verified record (office). Campus and department lists come from Settings; free text when none are set.
export function StudentForm({ s, campuses, departments, action }: {
  s?: Partial<StudentRow>; campuses: string[]; departments: string[]; action: (p: ActionResult, f: FormData) => Promise<ActionResult>;
}) {
  const v = (k: keyof StudentRow) => (s?.[k] === null || s?.[k] === undefined ? "" : String(s[k]));
  const text = (k: keyof StudentRow, opts: { required?: boolean; type?: string; max?: number; step?: string; ph?: string } = {}) => (
    <div>
      <label htmlFor={`sf-${k}`} className={labelCls}>{FIELD_LABEL[k]}</label>
      <input id={`sf-${k}`} name={k} type={opts.type ?? "text"} required={opts.required} maxLength={opts.max} step={opts.step} placeholder={opts.ph}
        defaultValue={v(k)} className={inputCls} />
    </div>
  );
  const pick = (k: "campus" | "department", list: string[]) => list.length ? (
    <div>
      <label htmlFor={`sf-${k}`} className={labelCls}>{FIELD_LABEL[k]}</label>
      <select id={`sf-${k}`} name={k} defaultValue={v(k)} className={inputCls}><option value="">—</option>{list.map((x) => <option key={x}>{x}</option>)}{v(k) && !list.includes(v(k)) && <option>{v(k)}</option>}</select>
    </div>
  ) : text(k, { max: k === "campus" ? 80 : 120 });
  return (
    <ActionForm action={action} className="space-y-4">
      {s?.id && <input type="hidden" name="id" value={s.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        {text("roll_number", { required: true, max: 40 })}
        {text("full_name", { required: true, max: 150 })}
        {text("email", { type: "email", max: 200 })}
        {text("phone", { max: 20 })}
        {text("dob", { type: "date" })}
        <div>
          <label htmlFor="sf-gender" className={labelCls}>Gender (reports only)</label>
          <select id="sf-gender" name="gender" defaultValue={v("gender")} className={inputCls}><option value="">—</option>{GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}</select>
        </div>
        {pick("campus", campuses)}
        {pick("department", departments)}
        {text("programme", { max: 120, ph: "B.Tech" })}
        {text("branch", { max: 120 })}
        {text("batch_year", { type: "number", ph: "2026" })}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {text("tenth_pct", { type: "number", step: "0.01" })}
        {text("twelfth_pct", { type: "number", step: "0.01" })}
        {text("diploma_pct", { type: "number", step: "0.01" })}
        {text("ug_pct", { type: "number", step: "0.01" })}
        {text("cgpa", { type: "number", step: "0.01" })}
        {text("active_backlogs", { type: "number" })}
        {text("history_backlogs", { type: "number" })}
        {text("gap_months", { type: "number" })}
      </div>
      <Submit className={btnPrimary}>{s?.id ? "Save" : "Add student"}</Submit>
    </ActionForm>
  );
}
