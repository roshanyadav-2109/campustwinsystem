import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputBase, btnGhost } from "@/components/ui";
import { CompareView } from "./compare-view";

export const metadata = { title: "Compare tax regimes" };
export const dynamic = "force-dynamic";

function currentFy(): string {
  const d = new Date();
  return `${d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1}-04-01`;
}

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ e?: string; fy?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const payroll = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head") || ctx.roles.includes("accounts");
  if (!ctx.employeeId && !payroll) redirect("/home");
  const fy = sp.fy && /^\d{4}-04-01$/.test(sp.fy) ? sp.fy : currentFy();
  const asked = sp.e && /^\d+$/.test(sp.e) ? Number(sp.e) : null;
  const emp = payroll && asked ? asked : ctx.employeeId;
  const { data: people } = payroll
    ? await db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500)
    : { data: [] };
  const { data: secs } = await db.from("tax_section").select("code, label, cap, kind, sort, effective_from").lte("effective_from", fy).order("effective_from", { ascending: false });
  const seen = new Set<string>();
  const sections = ((secs ?? []) as { code: string; label: string; cap: number | null; kind: string; sort: number }[])
    .filter((s) => {
      if (seen.has(s.code)) return false;
      seen.add(s.code);
      return s.code !== "sec_80ccd2";
    })
    .sort((a, b) => a.sort - b.sort)
    .map((s) => ({ code: s.code, label: s.label, cap: s.cap === null ? null : Number(s.cap), kind: s.kind }));
  const fyLabel = (s: string) => `${s.slice(0, 4)}-${String(Number(s.slice(0, 4)) + 1).slice(2)}`;
  const years = [0, 1].map((n) => `${Number(currentFy().slice(0, 4)) - n}-04-01`);

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Compare tax regimes" sub={`Financial year ${fyLabel(fy)}: your pay and declaration worked out under both regimes. Nothing you try here is saved.`}>
        <Link href="/declaration" className={btnGhost}>Back to declaration</Link>
      </PageHeader>
      <form method="get" className="flex flex-wrap items-center gap-2">
        {payroll && (
          <select name="e" defaultValue={emp ?? ""} className={inputBase} aria-label="Person">
            {ctx.employeeId && <option value={ctx.employeeId}>Myself</option>}
            {((people ?? []) as { id: number; full_name: string; code: string }[]).filter((p) => p.id !== ctx.employeeId).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}
          </select>
        )}
        <select name="fy" defaultValue={fy} className={inputBase} aria-label="Year">{years.map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}</select>
        <button className={btnGhost}>Show</button>
      </form>
      {emp ? <CompareView key={`${emp}-${fy}`} employeeId={emp} fy={fy} sections={sections} /> : <Section><p className="text-[13.5px] text-cx-muted">Choose a person.</p></Section>}
    </div>
  );
}
