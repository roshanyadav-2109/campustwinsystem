import { progWord } from "@/lib/roles";
import { requireHead } from "@/lib/context";
import { programmesOf } from "@/lib/data";
import { LEVELS, type Programme } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveProgramme } from "../actions";
import { loose } from "@/lib/loose";
import { saveProgrammeAdmit } from "../../offers/actions";

type Admit = { id: number; ct_class_id: number | null; accept_fee: number | null };
type CtClass = { class_id: number; class_name: string; school_id: number; school_name: string };

export const metadata = { title: "Programmes" };
export const dynamic = "force-dynamic";

const LEVEL = Object.fromEntries(LEVELS);
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Fields({ p, campuses, departments }: { p?: Programme; campuses: string[]; departments: string[] }) {
  const k = p ? `-${p.id}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div><label htmlFor={`code${k}`} className={labelCls}>Code<Req /></label><input id={`code${k}`} name="code" required maxLength={20} defaultValue={p?.code ?? ""} placeholder="BTECH-CSE" className={inputCls} /></div>
      <div><label htmlFor={`name${k}`} className={labelCls}>Name<Req /></label><input id={`name${k}`} name="name" required maxLength={120} defaultValue={p?.name ?? ""} placeholder="B.Tech Computer Science" className={inputCls} /></div>
      <div><label htmlFor={`level${k}`} className={labelCls}>Level</label>
        <select id={`level${k}`} name="level" defaultValue={p?.level ?? "ug"} className={inputCls}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`dur${k}`} className={labelCls}>Duration (years)</label><input id={`dur${k}`} name="duration_years" type="number" min={0.5} max={7} step={0.5} defaultValue={p?.duration_years ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`campus${k}`} className={labelCls}>Campus</label>
        {campuses.length ? (
          <select id={`campus${k}`} name="campus" defaultValue={p?.campus ?? ""} className={inputCls}><option value="">Any</option>{campuses.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        ) : <input id={`campus${k}`} name="campus" maxLength={120} defaultValue={p?.campus ?? ""} className={inputCls} />}</div>
      <div><label htmlFor={`dept${k}`} className={labelCls}>Department</label>
        {departments.length ? (
          <select id={`dept${k}`} name="department" defaultValue={p?.department ?? ""} className={inputCls}><option value="">None</option>{departments.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        ) : <input id={`dept${k}`} name="department" maxLength={120} defaultValue={p?.department ?? ""} className={inputCls} />}</div>
      <div><label htmlFor={`intake${k}`} className={labelCls}>Seats this cycle</label><input id={`intake${k}`} name="intake" type="number" min={1} max={20000} defaultValue={p?.intake ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`fee${k}`} className={labelCls}>Application fee (₹)</label><input id={`fee${k}`} name="app_fee" type="number" min={0} max={100000} step={1} defaultValue={p?.app_fee ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-2"><label htmlFor={`elig${k}`} className={labelCls}>Eligibility</label><input id={`elig${k}`} name="eligibility" maxLength={500} defaultValue={p?.eligibility ?? ""} placeholder="Class 12 with Physics, Chemistry and Maths, 50% (45% reserved categories)" className={inputCls} /></div>
      <div><label htmlFor={`sort${k}`} className={labelCls}>Order in lists</label><input id={`sort${k}`} name="sort" type="number" min={0} max={999} defaultValue={p?.sort ?? 100} className={inputCls} /></div>
      <label className="flex items-center gap-2 self-end pb-1.5 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={p ? p.is_open : true} className="h-4 w-4 accent-cx-text" /> Open for enquiries this cycle</label>
    </div>
  );
}

// The programmes admitted to: every enquiry, application and (later) seat matrix and offer points at one of these.
export default async function Programmes() {
  const ctx = await requireHead();
  const [list, { data: ad }, { data: cl }] = await Promise.all([
    programmesOf(ctx),
    loose(ctx.db).from("programme").select("id, ct_class_id, accept_fee").eq("org_id", ctx.org.id),
    loose(ctx.db).rpc("ct_classes", { p_org: ctx.org.id }),
  ]);
  const admit = new Map(((ad ?? []) as Admit[]).map((x) => [x.id, x]));
  const classes = (cl ?? []) as CtClass[];
  const schools = [...new Set(classes.map((c) => c.school_name))];
  return (
    <div className="max-w-[1040px] space-y-4">
      <PageHeader title={progWord(ctx.brand.kind, true)} sub={ctx.brand.kind === "school" ? "The classes parents can enquire and apply for. Each class links to its CampusTwin class for admission." : "What students can enquire and apply for. Closed programmes stay on old enquiries."} />
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Programme" }, { label: "Level" }, { label: "Campus" }, { label: "Seats", right: true }, { label: "Fee", right: true }, { label: "CampusTwin class" }, { label: "Open" }, { label: "" }]}>
            {list.map((p) => (
              <tr key={p.id} className="align-top">
                <td className={td}><span className="text-cx-text">{p.name}</span><span className="block text-[12.5px] text-cx-muted">{p.code}{p.department ? ` · ${p.department}` : ""}</span></td>
                <td className={td}>{LEVEL[p.level] ?? p.level}</td>
                <td className={td}>{p.campus ?? "Any"}</td>
                <td className={`${td} text-right tabular-nums`}>{p.intake ?? ""}</td>
                <td className={`${td} text-right tabular-nums`}>{p.app_fee != null ? `₹${p.app_fee.toLocaleString("en-IN")}` : ""}</td>
                <td className={td}>{classes.find((c) => c.class_id === admit.get(p.id)?.ct_class_id)?.class_name ?? <span className="text-cx-muted">Not linked</span>}{admit.get(p.id)?.accept_fee ? <span className="block text-[12.5px] text-cx-muted">Seat fee ₹{admit.get(p.id)!.accept_fee!.toLocaleString("en-IN")}</span> : null}</td>
                <td className={td}>{p.is_open ? "Yes" : "No"}</td>
                <td className={`${td} text-right`}>
                  <details className="text-left">
                    <summary className={`${btnGhost} cursor-pointer list-none`}>Edit</summary>
                    <div className="mt-3 w-[min(640px,80vw)] rounded-md border border-cx-line bg-cx-card p-4">
                      <ActionForm action={saveProgramme} className="space-y-3"><Fields p={p} campuses={ctx.campuses} departments={ctx.departments} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                      <ActionForm action={saveProgrammeAdmit} className="mt-4 grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-2">
                        <input type="hidden" name="programme" value={p.id} />
                        <p className="text-[13.5px] font-medium text-cx-text sm:col-span-2">Admit into CampusTwin</p>
                        <div><label htmlFor={`cls-${p.id}`} className={labelCls}>CampusTwin class</label>
                          <select id={`cls-${p.id}`} name="class_id" defaultValue={admit.get(p.id)?.ct_class_id ?? ""} className={inputCls}>
                            <option value="">Not linked</option>
                            {schools.map((sc) => <optgroup key={sc} label={sc}>{classes.filter((c) => c.school_name === sc).map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}</optgroup>)}
                          </select></div>
                        <div><label htmlFor={`sf-${p.id}`} className={labelCls}>Seat-acceptance fee (₹)</label><input id={`sf-${p.id}`} name="accept_fee" type="number" min={0} step={1} defaultValue={admit.get(p.id)?.accept_fee ?? ""} className={inputCls} /></div>
                        <div className="sm:col-span-2"><Submit className={btnPrimary}>Save</Submit></div>
                      </ActionForm>
                    </div>
                  </details>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No programmes yet. Add the first one below.</Empty>}
      </Section>
      <Section title="Add a programme">
        <ActionForm action={saveProgramme} reset className="space-y-3"><Fields campuses={ctx.campuses} departments={ctx.departments} /><Submit className={btnPrimary} pending="Adding">Add programme</Submit></ActionForm>
      </Section>
    </div>
  );
}
