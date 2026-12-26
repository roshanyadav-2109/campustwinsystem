import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, inputCls, labelCls, btnPrimary, btnQuiet, Status, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveRule, removeRule, saveRouting } from "../actions";

export const metadata = { title: "Email, sorting rules" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

const WHERE: Record<string, string> = { subject_body: "Subject and message", subject: "Subject only", sender: "Sender address" };
const WHO: Record<string, string> = { anyone: "Anyone", staff: "Staff senders only", not_staff: "Not staff" };

export default async function EmailRouting() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const canEdit = ctx.isOwner || ctx.isDeskAdmin || ctx.it;
  const [{ data: ms }, { data: rules }, { data: teams }, { data: types }] = await Promise.all([
    db.from("mail_settings").select("triage_team_id, staff_domains, staff_emails").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("mail_rule").select("*").eq("org_id", ctx.org.id).order("sort").order("id"),
    db.from("team_unit").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("ticket_type").select("id, name").eq("org_id", ctx.org.id).order("name"),
  ]);
  const teamName = new Map<number, string>((teams ?? []).map((t: any) => [t.id, t.name]));
  const typeName = new Map<number, string>((types ?? []).map((t: any) => [t.id, t.name]));
  const teamSelect = (name: string, v: number | null | undefined, blank: string) => (
    <select name={name} defaultValue={v ?? ""} className={inputCls}><option value="">{blank}</option>{(teams ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
  );
  const typeSelect = (name: string, v: number | null | undefined, blank: string) => (
    <select name={name} defaultValue={v ?? ""} className={inputCls}><option value="">{blank}</option>{(types ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
  );
  const ruleForm = (r: any | null) => (
    <ActionForm action={saveRule} reset={!r} className="grid gap-3 sm:grid-cols-2">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div><label className={labelCls}>Rule name</label><input name="name" required maxLength={80} defaultValue={r?.name ?? ""} placeholder="Scholarship questions" className={inputCls} /></div>
      <div><label className={labelCls}>Order (lower is checked first)</label><input name="sort" type="number" min={0} max={100000} defaultValue={r?.sort ?? 100} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls}>Words or phrases, one per line (a trailing * means starts with, for example refund*)</label>
        <textarea name="words" required rows={4} defaultValue={(r?.words ?? []).join("\n")} className={inputCls} /></div>
      <div><label className={labelCls}>Look in</label>
        <select name="match_in" defaultValue={r?.match_in ?? "subject_body"} className={inputCls}>{Object.entries(WHERE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className={labelCls}>Applies to</label>
        <select name="sender_scope" defaultValue={r?.sender_scope ?? "anyone"} className={inputCls}>{Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className={labelCls}>Team</label>{teamSelect("team_id", r?.team_id, "Team of the request type")}</div>
      <div><label className={labelCls}>Request type</label>{typeSelect("type_id", r?.type_id, "No type")}</div>
      <div><label className={labelCls}>Request type when a staff member writes</label>{typeSelect("staff_type_id", r?.staff_type_id, "Same as above")}</div>
      <div><label className={labelCls}>Priority</label>
        <select name="priority" defaultValue={r?.priority ?? ""} className={inputCls}><option value="">From the address or type</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="active" defaultChecked={r ? r.active : true} className="h-4 w-4" /> In use</label>
      <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">{r ? "Save rule" : "Add rule"}</Submit></div>
    </ActionForm>
  );

  return (
    <div className="grid max-w-[900px] gap-4">
      <Section title="How general mail is sorted" desc="The first rule that fits decides the team and request type. Confidential addresses are never sorted.">
        {canEdit ? (
          <ActionForm action={saveRouting} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className={labelCls}>Team when no rule fits</label>{teamSelect("triage_team_id", ms?.triage_team_id, "The address's own team")}</div>
            <div><label className={labelCls}>Staff email domains, one on each line</label><textarea name="staff_domains" rows={3} defaultValue={(ms?.staff_domains ?? []).join("\n")} placeholder="yourcollege.edu" className={inputCls} /></div>
            <div><label className={labelCls}>Other staff email addresses, one on each line</label><textarea name="staff_emails" rows={3} defaultValue={(ms?.staff_emails ?? []).join("\n")} className={inputCls} /></div>
            <p className="text-[12.5px] text-cx-muted sm:col-span-2">Mail from these gets the staff request type. This does not prove who sent it, so keep sensitive things out of staff request types.</p>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner or a desk admin can change this.</p>}
      </Section>

      <Section title="Rules" flush>
        {(rules ?? []).length === 0 ? <Empty>No rules yet. Add your own below, or use Add the usual addresses in Addresses.</Empty> : (
          <ul className="divide-y divide-cx-line">
            {(rules ?? []).map((r: any) => (
              <li key={r.id}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-[13.5px] hover:bg-cx-raised">
                    <span className="w-8 tabular-nums text-cx-muted">{r.sort}</span>
                    <span className="min-w-[200px] font-medium text-cx-text">{r.name}</span>
                    <span className="max-w-[300px] truncate text-cx-text-2">{(r.words as string[]).join(", ")}</span>
                    <span className="text-cx-muted">{r.team_id ? teamName.get(r.team_id) : r.type_id ? "Team of the type" : "No team"}{r.type_id ? `, ${typeName.get(r.type_id) ?? ""}` : ""}{r.sender_scope !== "anyone" ? `, ${WHO[r.sender_scope].toLowerCase()}` : ""}</span>
                    <span className="ml-auto"><Status tone={r.active ? "ok" : "off"}>{r.active ? "On" : "Off"}</Status></span>
                  </summary>
                  <div className="border-t border-cx-line bg-cx-raised/40 px-5 py-4">
                    {canEdit ? (
                      <div className="grid gap-3">
                        {ruleForm(r)}
                        <ActionForm action={removeRule}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet}>Remove rule</Submit></ActionForm>
                      </div>
                    ) : <p className="text-[13px] text-cx-text-2">Words: {(r.words as string[]).join(", ")}</p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <div className="border-t border-cx-line p-5">
            <p className="mb-3 text-[13.5px] font-medium text-cx-text">Add a rule</p>
            {ruleForm(null)}
          </div>
        )}
      </Section>
    </div>
  );
}
