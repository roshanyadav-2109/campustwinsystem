import { FIELD_GROUPS, full, type Rules } from "@/lib/policy";
import { inputCls, labelCls } from "@/components/ui";

// The rule inputs (server component). Used by the policy editor and the simulation form.
export function RuleFields({ rules }: { rules: Rules | null | undefined }) {
  const r = full(rules) as Record<string, unknown>;
  return (
    <div className="space-y-5">
      {FIELD_GROUPS.map((g) => (
        <fieldset key={g.title} className="space-y-3">
          <legend className="text-[14px] font-semibold text-cx-text">{g.title}</legend>
          {g.desc && <p className="text-[12.5px] text-cx-muted">{g.desc}</p>}
          <div className="grid gap-3 md:grid-cols-2">
            {g.fields.map((f) => {
              const id = `r_${f.key}`;
              const v = r[f.key];
              if (f.kind === "bool") return (
                <label key={f.key} htmlFor={id} className="flex items-start gap-2 text-[13.5px] text-cx-text-2">
                  <input id={id} name={f.key} type="checkbox" defaultChecked={!!v} className="mt-1" />
                  <span>{f.label}{f.help && <span className="block text-[12px] text-cx-faint">{f.help}</span>}</span>
                </label>
              );
              if (f.kind === "choice") return (
                <div key={f.key}>
                  <label className={labelCls} htmlFor={id}>{f.label}</label>
                  <select id={id} name={f.key} defaultValue={String(v ?? "")} className={inputCls}>{f.options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                </div>
              );
              return (
                <div key={f.key} className={f.kind === "text" ? "md:col-span-2" : ""}>
                  <label className={labelCls} htmlFor={id}>{f.label}</label>
                  <input id={id} name={f.key} defaultValue={v == null ? "" : String(v)} className={inputCls}
                    type={f.kind === "date" ? "date" : "text"} inputMode={f.kind === "text" || f.kind === "date" ? undefined : "decimal"} maxLength={f.kind === "text" ? 500 : 20} />
                  {f.help && <p className="mt-1 text-[12px] text-cx-faint">{f.help}</p>}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
