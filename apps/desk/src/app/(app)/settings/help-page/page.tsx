import { requireAdmin } from "@/lib/context";
import { Section, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSettings, addCategory, toggleCategory } from "../../actions";

export const metadata = { title: "Help page" };
const P = [["urgent", "Urgent"], ["high", "High"], ["normal", "Normal"], ["low", "Low"]] as const;

export default async function Settings() {
  const { db, org } = await requireAdmin();
  const [{ data: s }, { data: cats }] = await Promise.all([
    db.from("settings").select("*").eq("org_id", org.id).single(),
    db.from("category").select("id, name, active").eq("org_id", org.id).order("name"),
  ]);
  if (!s) return null;
  return (
    <div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Your public page">
          <ActionForm action={saveSettings} className="space-y-4">
            <div><label htmlFor="display_name" className={labelCls}>Name shown on the help page</label><input id="display_name" name="display_name" maxLength={200} defaultValue={s.display_name ?? ""} className={inputCls} /></div>
            <p className="break-all font-mono text-[12.5px] text-cx-text">desk.campustwin.org/help/{s.public_code}</p>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="form_open" defaultChecked={s.form_open} className="h-4 w-4 accent-cx-text" /> People can send requests from this page</label>
            <div>
              <p className="mb-1 text-[12.5px] font-medium text-cx-text-2">Time limits in hours</p>
              <table className="w-full text-[13.5px]">
                <thead><tr className="text-left text-[12.5px] text-cx-muted"><th className="py-1 font-medium">Priority</th><th className="py-1 font-medium">First reply within <span className="text-cx-bad" aria-hidden="true">*</span></th><th className="py-1 font-medium">Resolve within <span className="text-cx-bad" aria-hidden="true">*</span></th></tr></thead>
                <tbody>
                  {P.map(([k, label]) => (
                    <tr key={k}>
                      <td className="py-1 text-cx-text">{label}</td>
                      <td className="py-1 pr-2"><label htmlFor={`respond_${k}`} className="text-[12.5px] text-cx-muted">{label}: first reply within (hours)</label><input id={`respond_${k}`} name={`respond_${k}`} required type="number" min={1} max={720} defaultValue={s[`respond_${k}` as keyof typeof s] as number} className={inputCls} /></td>
                      <td className="py-1"><label htmlFor={`resolve_${k}`} className="text-[12.5px] text-cx-muted">{label}: resolve within (hours)</label><input id={`resolve_${k}`} name={`resolve_${k}`} required type="number" min={1} max={2160} defaultValue={s[`resolve_${k}` as keyof typeof s] as number} className={inputCls} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
        <div className="space-y-4">
          <Section title="Subjects" desc="What people can choose when they send a request" flush>
            <ul className="divide-y divide-cx-line">
              {(cats ?? []).map((c) => (
                <li key={c.id} className={`flex items-center justify-between px-5 py-2 text-[14px] ${c.active ? "" : "text-cx-faint"}`}>
                  <span>{c.name}</span>
                  <ActionForm action={toggleCategory}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={c.active ? "0" : "1"} /><Submit className={btnQuiet}>{c.active ? "Hide" : "Show"}</Submit></ActionForm>
                </li>
              ))}
            </ul>
            <ActionForm action={addCategory} reset className="flex gap-2 border-t border-cx-line p-4">
              <label htmlFor="cat-name" className="text-[12.5px] text-cx-muted">Add a subject</label>
              <input id="cat-name" name="name" required maxLength={80} placeholder="Hostel" className={inputCls} />
              <Submit className={btnGhost} pending="Adding">Add</Submit>
            </ActionForm>
          </Section>
        </div>
      </div>
    </div>
  );
}
