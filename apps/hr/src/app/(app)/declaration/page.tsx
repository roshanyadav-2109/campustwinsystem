import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputBase, btnGhost } from "@/components/ui";
import { DeclarationForm } from "./declaration-form";

export const metadata = { title: "Tax declaration" };
export const dynamic = "force-dynamic";

function currentFy(): string {
  const d = new Date();
  return `${d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1}-04-01`;
}

type Sec = { code: string; effective_from: string; label: string; kind: string; cap: number | null; sort: number };
type Decl = { regime: string; metro: boolean; stage: string; prev_income: number; prev_tds: number };

export default async function Declaration({ searchParams }: { searchParams: Promise<{ e?: string; fy?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const payroll = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  if (!ctx.employeeId && !payroll) redirect("/home");
  const fy = sp.fy && /^\d{4}-04-01$/.test(sp.fy) ? sp.fy : currentFy();
  const asked = sp.e && /^\d+$/.test(sp.e) ? Number(sp.e) : null;
  const emp = payroll && asked ? asked : ctx.employeeId;
  const [people, secs] = await Promise.all([
    payroll ? db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500) : Promise.resolve({ data: [] }),
    db.from("tax_section").select("code, effective_from, label, kind, cap, sort").lte("effective_from", fy).order("effective_from", { ascending: false }),
  ]);
  const latest = new Map<string, Sec>();
  for (const s of (secs.data ?? []) as Sec[]) if (!latest.has(s.code)) latest.set(s.code, s);
  const sections = [...latest.values()].sort((a, b) => a.sort - b.sort).map((s) => ({ code: s.code, label: s.label, cap: s.cap === null ? null : Number(s.cap), kind: s.kind }));
  // read through the logged function (the tables are not readable directly)
  const { data: got } = emp ? await db.rpc("tax_declaration_get", { p_org: ctx.org.id, p_employee: emp, p_fy: fy }) : { data: null };
  const decl = (got ?? null) as (Decl & { id: number; items?: unknown[] }) | null;
  const items = (decl?.items ?? []) as { code: string; declared_amount: number; description: string | null; proof_key: string | null; status: string; verified_amount: number | null }[];
  const years = [0, 1, 2].map((n) => { const y = Number(currentFy().slice(0, 4)) - n; return `${y}-04-01`; });
  const fyLabel = (s: string) => `${s.slice(0, 4)}-${String(Number(s.slice(0, 4)) + 1).slice(2)}`;

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Tax declaration" sub={`Financial year ${fyLabel(fy)}: your choice of regime and the savings that lower the tax deducted from your salary`}>
        <Link href={`/declaration/compare?fy=${fy}${emp ? `&e=${emp}` : ""}`} className={btnGhost}>Compare tax regimes</Link>
        {payroll && <Link href={`/declaration/verify?fy=${fy}`} className={btnGhost}>Check proofs</Link>}
      </PageHeader>
      <form method="get" className="flex flex-wrap items-center gap-2">
        {payroll && (
          <select name="e" defaultValue={emp ?? ""} className={inputBase} aria-label="Person">
            {ctx.employeeId && <option value={ctx.employeeId}>Myself</option>}
            {((people.data ?? []) as { id: number; full_name: string; code: string }[]).filter((p) => p.id !== ctx.employeeId).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}
          </select>
        )}
        <select name="fy" defaultValue={fy} className={inputBase} aria-label="Year">{years.map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}</select>
        <button className={btnGhost}>Show</button>
      </form>
      {emp ? (
        <Section title="Declaration" desc="Tax on your salary is worked out from this each month. Without a declaration the new regime is used.">
          <DeclarationForm key={`${emp}-${fy}`} employeeId={emp} fy={fy} sections={sections}
            items={((items ?? []) as { code: string; declared_amount: number; description: string | null; proof_key: string | null; status: string; verified_amount: number | null }[]).map((i) => ({ ...i, declared_amount: Number(i.declared_amount), verified_amount: i.verified_amount === null ? null : Number(i.verified_amount) }))}
            regime={decl?.regime ?? "new"} metro={decl?.metro ?? false} prevIncome={Number(decl?.prev_income ?? 0)} prevTds={Number(decl?.prev_tds ?? 0)} payroll={payroll}
            locked={!payroll && decl?.stage === "proved"} />
        </Section>
      ) : <Section><p className="text-[13.5px] text-cx-muted">Choose a person.</p></Section>}
    </div>
  );
}
