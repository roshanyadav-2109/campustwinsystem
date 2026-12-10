import Link from "next/link";
import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveType, installStarter } from "../config-actions";

export const metadata = { title: "Request types" };
type T = { id: number; name: string; kind: string; description: string | null; audience: string; confidential: boolean; anonymous_allowed: boolean; allow_media: boolean; form_id: number | null; default_team_id: number | null; default_priority: string; public: boolean; workflow_id: number | null; sort: number; active: boolean; stage_days: number; committee_id: number | null; grievance_key: string | null };

// What people can ask for. Each type has a kind, who it is for, a form, the team that gets it first, and whether it is confidential.
export default async function Types({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const ctx = await requireConfig();
  const db = loose(ctx.db);
  const [{ data: types }, { data: forms }, { data: teams }, { data: wfs }, { data: comms }] = await Promise.all([
    db.from("ticket_type").select("*").eq("org_id", ctx.org.id).order("sort").order("name"),
    db.from("form").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("team_unit").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    db.from("workflow").select("id, name").eq("org_id", ctx.org.id).order("name").then((r: { data: unknown }) => r, () => ({ data: [] })),
    db.from("committee").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name").then((r: { data: unknown }) => r, () => ({ data: [] })),
  ]);
  const list = (types ?? []) as T[];
  const editId = (await searchParams).edit;
  const edit = list.find((t) => String(t.id) === editId);
  const x = edit;
  const check = (v?: boolean) => ({ defaultChecked: v });
  return (
    <div>
      <PageHeader title="Request types" sub="What students, parents and staff can ask for">
        <ActionForm action={installStarter}><Submit className={btnGhost} pending="Installing">Install the starter set</Submit></ActionForm>
      </PageHeader>
      <Section title={x ? `Edit: ${x.name}` : "Add a request type"} right={x && <Link href="/settings/types" className={linkCls}>Cancel</Link>}>
        <ActionForm action={saveType} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" key={x?.id ?? "new"}>
          {x && <input type="hidden" name="id" value={x.id} />}
          <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={100} defaultValue={x?.name} className={inputCls} /></div>
          <div><label htmlFor="kind" className={labelCls}>Kind</label><select id="kind" name="kind" defaultValue={x?.kind ?? "request"} className={inputCls}><option value="request">Request</option><option value="complaint">Complaint</option><option value="grievance">Grievance</option><option value="incident">Incident</option></select></div>
          <div><label htmlFor="audience" className={labelCls}>For</label><select id="audience" name="audience" defaultValue={x?.audience ?? "anyone"} className={inputCls}><option value="anyone">Anyone</option><option value="student">Students</option><option value="parent">Parents</option><option value="staff">Staff</option></select></div>
          <div className="sm:col-span-2 lg:col-span-3"><label htmlFor="description" className={labelCls}>Short description (shown on the help page)</label><input id="description" name="description" maxLength={300} defaultValue={x?.description ?? ""} className={inputCls} /></div>
          <div><label htmlFor="form_id" className={labelCls}>Form</label><select id="form_id" name="form_id" defaultValue={x?.form_id ?? ""} className={inputCls}><option value="">No extra questions</option>{((forms ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
          <div><label htmlFor="default_team_id" className={labelCls}>First goes to</label><select id="default_team_id" name="default_team_id" defaultValue={x?.default_team_id ?? ""} className={inputCls}><option value="">No team</option>{((teams ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
          <div><label htmlFor="default_priority" className={labelCls}>Usual priority</label><select id="default_priority" name="default_priority" defaultValue={x?.default_priority ?? "normal"} className={inputCls}><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></div>
          <div><label htmlFor="workflow_id" className={labelCls}>Statutory workflow</label><select id="workflow_id" name="workflow_id" defaultValue={x?.workflow_id ?? ""} className={inputCls}><option value="">None (ordinary request)</option>{((wfs ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
          <div><label htmlFor="committee_id" className={labelCls}>Committee (confidential cases go only here)</label><select id="committee_id" name="committee_id" defaultValue={x?.committee_id ?? ""} className={inputCls}><option value="">None</option>{((comms ?? []) as { id: number; name: string }[]).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
          <div><label htmlFor="stage_days" className={labelCls}>Grievances: days before it moves up</label><input id="stage_days" name="stage_days" type="number" required min={1} max={90} defaultValue={x?.stage_days ?? 7} className={inputCls} /></div>
          <div><label htmlFor="sort" className={labelCls}>Order on the page</label><input id="sort" name="sort" type="number" defaultValue={x?.sort ?? 0} className={inputCls} /></div>
          <fieldset className="flex flex-wrap items-end gap-x-5 gap-y-2 text-[13.5px] text-cx-text-2 sm:col-span-2 lg:col-span-3">
            <label className="flex items-center gap-1.5"><input type="checkbox" name="public" {...check(x?.public ?? true)} className="accent-cx-text" /> Shown on the help page and to linked products</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" name="confidential" {...check(x?.confidential)} className="accent-cx-text" /> Confidential (only the named case team sees it)</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" name="anonymous_allowed" {...check(x?.anonymous_allowed)} className="accent-cx-text" /> Can be filed anonymously</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" name="allow_media" {...check(x?.allow_media)} className="accent-cx-text" /> Accepts audio and video (25 MB)</label>
            {x && <label className="flex items-center gap-1.5"><input type="checkbox" name="active" {...check(x.active)} className="accent-cx-text" /> In use</label>}
          </fieldset>
          <div><Submit className={btnPrimary}>{x ? "Save" : "Add"}</Submit></div>
        </ActionForm>
      </Section>
      <div className="mt-4"><Section flush>
        {list.length === 0 ? <Empty>No request types yet. Install the starter set for students and staff, or add your own.</Empty> : (
          <Table head={[{ label: "Type" }, { label: "For" }, { label: "Kind" }, { label: "Visible" }, { label: "" }]}>
            {list.map((t) => (
              <tr key={t.id} className={t.active ? "" : "opacity-60"}>
                <td className={td}>{t.name}{t.confidential ? <span className="ml-2 text-[12px] text-cx-muted">confidential</span> : null}{t.workflow_id ? <span className="ml-2 text-[12px] text-cx-muted">statutory</span> : null}{t.kind === "grievance" ? <span className="ml-2 text-[12px] text-cx-muted">moves up after {t.stage_days} days</span> : null}</td>
                <td className={td}>{t.audience}</td><td className={td}>{t.kind}</td><td className={td}>{t.public ? "Public" : "Staff only"}{t.active ? "" : ", not in use"}</td>
                <td className={`${td} text-right`}><Link href={`/settings/types?edit=${t.id}`} className={linkCls}>Edit</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </Section></div>
    </div>
  );
}
