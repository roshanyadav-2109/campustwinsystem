import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { inr } from "@/lib/payroll";
import { PageHeader, Section, Empty, Table, td, inputCls, btnGhost, btnPrimary, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setStage, verifyItem } from "../actions";

export const metadata = { title: "Check tax proofs" };
export const dynamic = "force-dynamic";

type Item = { id: number; employee_id: number; code: string; description: string | null; declared_amount: number; proof_key: string | null; verified_amount: number | null; status: string; note: string | null; declaration_id: number };
type Decl = { id: number; employee_id: number; regime: string; stage: string };

export default async function VerifyProofs({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!(ctx.roles.includes("payroll") || ctx.roles.includes("hr_head"))) redirect("/home");
  const db = loose(ctx.db);
  const d0 = new Date();
  const cur = `${d0.getUTCMonth() >= 3 ? d0.getUTCFullYear() : d0.getUTCFullYear() - 1}-04-01`;
  const fy = sp.fy && /^\d{4}-04-01$/.test(sp.fy) ? sp.fy : cur;
  const { data: decls } = await db.from("tax_declaration").select("id, employee_id, regime, stage").eq("org_id", ctx.org.id).eq("fy_start", fy).limit(2000);
  const ds = (decls ?? []) as Decl[];
  const ids = ds.map((d) => d.id);
  const [{ data: items }, { data: emps }, { data: secs }] = await Promise.all([
    ids.length ? db.from("tax_decl_item").select("id, employee_id, code, description, declared_amount, proof_key, verified_amount, status, note, declaration_id").in("declaration_id", ids).limit(10000) : Promise.resolve({ data: [] }),
    ids.length ? db.from("employee").select("id, full_name, code").in("id", ds.map((d) => d.employee_id)) : Promise.resolve({ data: [] }),
    db.from("tax_section").select("code, label").lte("effective_from", fy).order("effective_from", { ascending: false }),
  ]);
  const who = new Map<number, string>(((emps ?? []) as { id: number; full_name: string; code: string }[]).map((e) => [e.id, `${e.full_name} (${e.code})`]));
  const label = new Map<string, string>();
  for (const s of (secs ?? []) as { code: string; label: string }[]) if (!label.has(s.code)) label.set(s.code, s.label);
  const rows = ((items ?? []) as Item[]).filter((i) => Number(i.declared_amount) > 0).sort((a, b) => (who.get(a.employee_id) ?? "").localeCompare(who.get(b.employee_id) ?? ""));
  const stage = ds[0]?.stage === "proved" ? "proved" : "declared";
  const pending = rows.filter((r) => r.status === "declared").length;
  const own = (id: number) => id === ctx.employeeId;

  return (
    <div className="max-w-[1100px] space-y-5">
      <PageHeader title="Check tax proofs" sub={`Financial year ${fy.slice(0, 4)}-${String(Number(fy.slice(0, 4)) + 1).slice(2)} · ${pending} item(s) not checked`}>
        <Link href={`/declaration?fy=${fy}`} className="text-[13px] font-medium text-cx-link hover:underline">Declarations</Link>
      </PageHeader>
      <Section title="After the proofs are checked" desc="When proofs are in, switch the year to checked: from then only verified amounts lower the tax, and people cannot change their declaration.">
        <ActionForm action={setStage} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="fy" value={fy} />
          <input type="hidden" name="stage" value={stage === "proved" ? "declared" : "proved"} />
          <Status tone={stage === "proved" ? "ok" : "off"}>{stage === "proved" ? "Only verified amounts count" : "Declared amounts count"}</Status>
          <Submit className={stage === "proved" ? btnGhost : btnPrimary} pending="Saving">{stage === "proved" ? "Go back to declared amounts" : "Count only verified amounts"}</Submit>
        </ActionForm>
      </Section>
      <Section title="Declared items" flush>
        {rows.length ? (
          <Table head={[{ label: "Person" }, { label: "Item" }, { label: "Declared", right: true }, { label: "Proof" }, { label: "Decision" }]}>
            {rows.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={td}>{who.get(r.employee_id) ?? r.employee_id}</td>
                <td className={td}>{label.get(r.code) ?? r.code}{r.description ? <p className="text-[12px] text-cx-faint">{r.description}</p> : null}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.declared_amount)}</td>
                <td className={td}>{r.proof_key ? <a href={`/declaration/proof/${r.id}`} target="_blank" rel="noreferrer" className={linkCls}>Open</a> : <span className="text-cx-faint">None</span>}</td>
                <td className={td}>
                  {own(r.employee_id) ? <span className="text-[12.5px] text-cx-muted">You cannot check your own proofs</span> : (
                    <ActionForm action={verifyItem} className="flex flex-wrap items-center gap-1.5">
                      <input type="hidden" name="item" value={r.id} />
                      <input name="amount" inputMode="decimal" defaultValue={r.verified_amount ?? r.declared_amount} aria-label="Verified amount" className={inputCls + " !w-28"} />
                      <input name="note" defaultValue={r.note ?? ""} placeholder="Note" aria-label="Note" maxLength={300} className={inputCls + " !w-32"} />
                      <button name="status" value="verified" className={btnGhost}>{r.status === "verified" ? "Verified" : "Verify"}</button>
                      <button name="status" value="rejected" className={btnGhost}>{r.status === "rejected" ? "Rejected" : "Reject"}</button>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No declarations for this year.</Empty>}
      </Section>
    </div>
  );
}
