import { PhoneProgrammes } from "@/phone/setup/programmes";
import { onPhone } from "@/phone/on-phone";
import { progWord } from "@/lib/roles";
import { requireHead } from "@/lib/context";
import { programmesOf } from "@/lib/data";
import { LEVELS, type Programme } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { Panel } from "@/components/panel";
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
      <div><label htmlFor={`intake${k}`} className={labelCls}>Seats this session</label><input id={`intake${k}`} name="intake" type="number" min={1} max={20000} defaultValue={p?.intake ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`fee${k}`} className={labelCls}>Application fee (₹)</label><input id={`fee${k}`} name="app_fee" type="number" min={0} max={100000} step={1} defaultValue={p?.app_fee ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-2"><label htmlFor={`elig${k}`} className={labelCls}>Eligibility</label><input id={`elig${k}`} name="eligibility" maxLength={500} defaultValue={p?.eligibility ?? ""} placeholder="Class 12 with Physics, Chemistry and Maths, 50% (45% reserved categories)" className={inputCls} /></div>
      <div><label htmlFor={`sort${k}`} className={labelCls}>Order in lists</label><input id={`sort${k}`} name="sort" type="number" min={0} max={999} defaultValue={p?.sort ?? 100} className={inputCls} /></div>
      <label className="flex items-center gap-2 self-end pb-1.5 text-[13.5px] text-cx-text"><input type="checkbox" name="is_open" defaultChecked={p ? p.is_open : true} className="h-4 w-4 accent-cx-text" /> Open for enquiries</label>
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
  const most = Math.max(1, ...list.map((p) => p.intake ?? 0));
  const phone = await onPhone();
  const sheet = (p: Programme) => (
    <>
    {((a: Admit | undefined) => (<>
                      <ActionForm action={saveProgramme} className="space-y-4"><Fields p={p} campuses={ctx.campuses} departments={ctx.departments} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                      <ActionForm action={saveProgrammeAdmit} className="mt-6 space-y-3 border-t border-cx-line pt-5">
                        <input type="hidden" name="programme" value={p.id} />
                        <h3 className="text-[15px] font-semibold">Admit into CampusTwin</h3>
                        <div><label htmlFor={`cls-${p.id}`} className={labelCls}>CampusTwin class</label>
                          <select id={`cls-${p.id}`} name="class_id" defaultValue={a?.ct_class_id ?? ""} className={inputCls}>
                            <option value="">Not linked</option>
                            {schools.map((sc) => <optgroup key={sc} label={sc}>{classes.filter((c) => c.school_name === sc).map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}</optgroup>)}
                          </select></div>
                        <div><label htmlFor={`sf-${p.id}`} className={labelCls}>Seat-acceptance fee (₹)</label><input id={`sf-${p.id}`} name="accept_fee" type="number" min={0} step={1} defaultValue={a?.accept_fee ?? ""} className={inputCls} /></div>
                        <Submit className={btnGhost}>Save class and fee</Submit>
                      </ActionForm>
    </>))(admit.get(p.id))}
    </>
  );
  return (
    <div>
      <PageHeader title={progWord(ctx.brand.kind, true)}>
        <Panel button="Add programme" title="Add programme" className={btnPrimary}>
          <ActionForm action={saveProgramme} reset className="space-y-4"><Fields campuses={ctx.campuses} departments={ctx.departments} /><Submit className={btnPrimary} pending="Adding">Add programme</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && list.length ? <PhoneProgrammes rows={list} sheet={(id) => sheet(list.find((p) => p.id === id)!)} /> : (
      <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Programme" }, { label: "Level", hide: true }, { label: "Campus", hide: true }, { label: "Seats", hide: true, width: "170px" }, { label: "Fee", right: true, hide: true }, { label: "CampusTwin class", hide: true }, { label: "State" }, { label: "" }]}>
            {list.map((p) => {
              const a = admit.get(p.id);
              return (
                <tr key={p.id}>
                  <td className={td}><span className="block font-medium">{p.name}</span><span className="block text-[12.5px] text-cx-muted">{p.code}{p.department ? `, ${p.department}` : ""}</span></td>
                  <td className={tdHide}>{LEVEL[p.level] ?? p.level}</td>
                  <td className={tdHide}>{p.campus ?? "Any"}</td>
                  <td className={tdHide}>{p.intake != null && <span className="flex items-center gap-2.5"><span aria-hidden="true" className="h-[8px] flex-1 overflow-hidden rounded-full bg-[#dfe9f7]"><span className="block h-full rounded-full bg-cx-blue" style={{ width: `${(p.intake / most) * 100}%` }} /></span><span className="w-10 text-right font-semibold tabular-nums">{p.intake}</span></span>}</td>
                  <td className={`${tdHide} text-right tabular-nums`}>{p.app_fee != null ? `₹${p.app_fee.toLocaleString("en-IN")}` : ""}</td>
                  <td className={tdHide}>{classes.find((c) => c.class_id === a?.ct_class_id)?.class_name ?? <span className="text-cx-faint">Not linked</span>}{a?.accept_fee ? <span className="block text-[12.5px] text-cx-muted">Seat fee ₹{a.accept_fee.toLocaleString("en-IN")}</span> : null}</td>
                  <td className={td}><Chip tone={p.is_open ? "ok" : "off"}>{p.is_open ? "Open" : "Closed"}</Chip></td>
                  <td className={`${td} text-right`}>
                    <Panel button="Edit" title={p.name} label={`Edit ${p.name}`}>{sheet(p)}                    </Panel>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No programmes yet</Empty>}
      </Section>
      )}
    </div>
  );
}
