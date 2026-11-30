import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PROMO_STATUS, PROMO_TONE } from "@/lib/recruit";
import { PageHeader, Section, Empty, Status, Table, td, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { openCase } from "./actions";

export const metadata = { title: "Promotion files" };

type Case = { id: number; employee_id: number; snapshot: { name?: string }; from_level: string | null; to_level: string | null; years_in_level: number; status: string; created_at: string };

export default async function Promotion() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: hrFlag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const hr = hrFlag === true;
  if (!hr && !ctx.employeeId) redirect("/home");
  const [{ data }, { data: tpl }] = await Promise.all([
    db.from("promotion_case").select("id, employee_id, snapshot, from_level, to_level, years_in_level, status, created_at").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(300),
    db.from("promotion_template").select("id, name, min_years").eq("org_id", ctx.org.id).eq("active", true).order("name"),
  ]);
  const cases = (data ?? []) as Case[];
  const ids = [...new Set(cases.map((c) => c.employee_id))];
  const { data: emps } = ids.length ? await db.from("employee").select("id, full_name, code").in("id", ids) : { data: [] };
  const who = new Map<number, string>((emps ?? []).map((e: { id: number; full_name: string; code: string }) => [e.id, `${e.full_name} (${e.code})`]));
  let everyone: { id: number; full_name: string; code: string }[] = [];
  if (hr) everyone = (await db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500)).data ?? [];

  return (
    <div className="max-w-[960px]">
      <PageHeader title="Promotion files" sub="Career advancement: claims, evidence, committee review and the outcome">
        {hr && <Link href="/promotion/templates" className={btnGhost}>Templates</Link>}
      </PageHeader>
      <div className="space-y-4">
        <Section title={hr ? "Files" : "My files and files I review"} flush>
          {cases.length ? (
            <Table head={[{ label: "Person" }, { label: "Template" }, { label: "Level" }, { label: "Status" }, { label: "" }]}>
              {cases.map((c) => (
                <tr key={c.id} className="border-t border-cx-line">
                  <td className={td}>{who.get(c.employee_id) ?? "Employee"}<p className="text-[12.5px] text-cx-muted">Opened {fmtDate(c.created_at.slice(0, 10))}</p></td>
                  <td className={td}>{c.snapshot?.name}</td>
                  <td className={td}>{[c.from_level, c.to_level].filter(Boolean).join(" to ")}<p className="text-[12.5px] text-cx-muted">{c.years_in_level} years in the level</p></td>
                  <td className={td}><Status tone={PROMO_TONE[c.status]}>{PROMO_STATUS[c.status]}</Status></td>
                  <td className={`${td} text-right`}><Link href={`/promotion/${c.id}`} className={btnGhost}>Open</Link></td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No promotion files.</Empty>}
        </Section>
        {(hr || ctx.employeeId) && (
          <Section title="Open a file" desc={hr ? "For anyone. If they are not yet eligible, give the reason." : "You can open a file once you have the years the template asks for."}>
            {(tpl ?? []).length ? (
              <ActionForm action={openCase} className="grid gap-3 sm:grid-cols-2">
                {hr && (
                  <div><label htmlFor="oc-e" className={labelCls}>Person</label>
                    <select id="oc-e" name="employee_id" defaultValue={ctx.employeeId ?? ""} className={inputCls}>{everyone.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.code})</option>)}</select></div>
                )}
                <div><label htmlFor="oc-t" className={labelCls}>Template</label>
                  <select id="oc-t" name="template_id" className={inputCls}>{(tpl ?? []).map((t: { id: number; name: string; min_years: number }) => <option key={t.id} value={t.id}>{t.name} ({t.min_years} years)</option>)}</select></div>
                {hr && <div className="sm:col-span-2"><label htmlFor="oc-o" className={labelCls}>If not yet eligible: why this file is allowed</label><input id="oc-o" name="override_note" maxLength={500} className={inputCls} /></div>}
                <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Opening">Open a promotion file</Submit></div>
              </ActionForm>
            ) : <p className="text-[13.5px] text-cx-muted">No template yet. {hr ? "Add the standard templates in Hiring settings, or make one under Templates." : "Ask HR to set one up."}</p>}
          </Section>
        )}
      </div>
    </div>
  );
}
