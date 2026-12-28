import { PickField, type Option } from "@/components/picker";
import type { Programme, Source } from "@/lib/leads";
import { TEMPERATURES, localInput } from "@/lib/leads";
import { inputCls, labelCls, Section } from "@/components/ui";

export type LeadValues = {
  full_name?: string; phone?: string | null; alt_phone?: string | null; email?: string | null; city?: string | null; state?: string | null;
  dob?: string | null; parent_name?: string | null; last_exam?: string | null; last_exam_pct?: number | null; result_awaited?: boolean;
  entrance_exam?: string | null; entrance_score?: string | null; programme_id?: number | null; programme2_id?: number | null; source_id?: number | null;
  referred_by?: string | null; temperature?: string | null; next_follow_up_at?: string | null;
};

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// A titled group: its own section on the "New enquiry" page, a plain heading inside the edit sheet.
function Group({ title, boxed, children }: { title: string; boxed?: boolean; children: React.ReactNode }) {
  const grid = <div className={`grid gap-x-4 gap-y-3.5 sm:grid-cols-2 ${boxed ? "xl:grid-cols-4" : ""}`}>{children}</div>;
  return boxed
    ? <Section title={title}>{grid}</Section>
    : <div className="border-t border-cx-line pt-4 first:border-0 first:pt-0"><h3 className="mb-3 text-[14px] font-semibold text-cx-text">{title}</h3>{grid}</div>;
}

// The enquiry's fields, shared by "New enquiry" and the edit form on the enquiry page.
export function LeadFields({ v = {}, programmes, sources, isNew, boxed }: { v?: LeadValues; programmes: Programme[]; sources: Source[]; isNew?: boolean; boxed?: boolean }) {
  const f = (k: keyof LeadValues) => (v[k] == null ? "" : String(v[k]));
  return (
    <div className="space-y-4">
      <Group title="Student" boxed={boxed}>
        <div className="sm:col-span-2"><label htmlFor="full_name" className={labelCls}>Student&apos;s name<Req /></label>
          <input id="full_name" name="full_name" required minLength={2} maxLength={120} defaultValue={f("full_name")} className={inputCls} /></div>
        <div><label htmlFor="phone" className={labelCls}>Mobile{isNew && <Req />}</label>
          <input id="phone" name="phone" type="tel" inputMode="tel" maxLength={20} required={isNew} data-req-if={isNew ? "email=" : undefined} defaultValue={f("phone")} placeholder="98765 43210" className={inputCls} /></div>
        <div><label htmlFor="email" className={labelCls}>Email</label>
          <input id="email" name="email" type="email" maxLength={160} defaultValue={f("email")} className={inputCls} /></div>
        <div><label htmlFor="dob" className={labelCls}>Date of birth</label><input id="dob" name="dob" type="date" defaultValue={f("dob")} className={inputCls} /></div>
        <div><label htmlFor="city" className={labelCls}>City</label><input id="city" name="city" maxLength={80} defaultValue={f("city")} className={inputCls} /></div>
        <div><label htmlFor="state" className={labelCls}>State</label><input id="state" name="state" maxLength={60} defaultValue={f("state")} className={inputCls} /></div>
        <div><label htmlFor="parent_name" className={labelCls}>Parent&apos;s name</label><input id="parent_name" name="parent_name" maxLength={120} defaultValue={f("parent_name")} className={inputCls} /></div>
        <div><label htmlFor="alt_phone" className={labelCls}>Parent&apos;s or other mobile</label><input id="alt_phone" name="alt_phone" type="tel" maxLength={20} defaultValue={f("alt_phone")} className={inputCls} /></div>
      </Group>
      <Group title="Studies" boxed={boxed}>
        <div><label htmlFor="programme_id" className={labelCls}>Programme</label>
          <select id="programme_id" name="programme_id" defaultValue={f("programme_id")} className={inputCls}>
            <option value="">Not decided</option>
            {programmes.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code}){p.campus ? `, ${p.campus}` : ""}</option>)}
          </select></div>
        <div><label htmlFor="programme2_id" className={labelCls}>Second choice</label>
          <select id="programme2_id" name="programme2_id" defaultValue={f("programme2_id")} className={inputCls}>
            <option value="">None</option>
            {programmes.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
          </select></div>
        <div><label htmlFor="last_exam" className={labelCls}>Last exam</label><input id="last_exam" name="last_exam" maxLength={80} placeholder="Class 12 (CBSE), B.Sc" defaultValue={f("last_exam")} className={inputCls} /></div>
        <div><label htmlFor="last_exam_pct" className={labelCls}>Marks (%)</label>
          <input id="last_exam_pct" name="last_exam_pct" type="number" min={0} max={100} step="0.01" defaultValue={f("last_exam_pct")} className={inputCls} />
          <input type="hidden" name="result_awaited_shown" value="1" />
          <label className="mt-1 flex items-center gap-2 text-[12.5px] text-cx-text-2"><input type="checkbox" name="result_awaited" defaultChecked={!!v.result_awaited} className="h-4 w-4 accent-cx-text" /> Result awaited</label></div>
        <div><label htmlFor="entrance_exam" className={labelCls}>Entrance exam</label><input id="entrance_exam" name="entrance_exam" maxLength={60} placeholder="JEE Main, CAT, CUET" defaultValue={f("entrance_exam")} className={inputCls} /></div>
        <div><label htmlFor="entrance_score" className={labelCls}>Score or rank</label><input id="entrance_score" name="entrance_score" maxLength={30} defaultValue={f("entrance_score")} className={inputCls} /></div>
      </Group>
      <Group title="Enquiry" boxed={boxed}>
        <div><label htmlFor="source_id" className={labelCls}>How they heard of us</label>
          <PickField id="source_id" name="source_id" defaultValue={f("source_id")} className={inputCls} options={[["", isNew ? "Walk-in (default)" : "Not set", { icon: "person-fill" }], ...sources.filter((s) => s.is_active || String(s.id) === f("source_id")).map((s): Option => [String(s.id), `${s.name}${s.campaign ? `: ${s.campaign}` : ""}`, { source: s.kind }])]} /></div>
        <div><label htmlFor="referred_by" className={labelCls}>Referred by</label>
          <input id="referred_by" name="referred_by" maxLength={120} defaultValue={f("referred_by")} className={inputCls} /></div>
        <div><label htmlFor="temperature" className={labelCls}>Interest</label>
          <select id="temperature" name="temperature" defaultValue={f("temperature")} className={inputCls}>
            <option value="">Not judged yet</option>
            {TEMPERATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></div>
        {!isNew && <div><label htmlFor="next_follow_up_at" className={labelCls}>Next follow-up</label>
          <input id="next_follow_up_at" name="next_follow_up_at" type="datetime-local" defaultValue={localInput(v.next_follow_up_at)} className={inputCls} /></div>}
      </Group>
    </div>
  );
}
