import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { itRpc } from "@/lib/it";
import { Bars, Card } from "@/components/charts";
import { PageHeader, btnGhost, btnPrimary } from "@/components/ui";

export const metadata = { title: "IT home" };
export const dynamic = "force-dynamic";

type Issue = { key: string; title: string; count: number };

// The IT coordinator's home in Operations (0975): settings and fixes, never hostel, mess or transport records or money.
export default async function ItHome() {
  const ctx = await getOpsCtx();
  if (!ctx.it) redirect("/home");
  const issues = await itRpc<{ rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.orgId });
  const rows = (issues.data?.rows ?? []).filter((r) => Number(r.count) > 0).sort((a, b) => Number(b.count) - Number(a.count));
  return (
    <>
      <PageHeader title="IT home" sub="You change settings and fix sign-in problems. Hostel, mess, transport and student records stay with their heads." />
      <nav aria-label="Your daily work" className="mb-4 flex flex-wrap gap-2">
        <Link href="/it/sign-in-help" className={btnPrimary}>Help someone sign in</Link>
        <Link href="/units" className={btnGhost}>Units and who works in them</Link>
        <Link href="/machines" className={btnGhost}>Attendance machines</Link>
        <Link href="/it/tickets/new" className={btnGhost}>Ask Eternity</Link>
      </nav>
      <div className="max-w-[720px]">
        <Card title="Problems now" href="/it/issues">
          {rows.length ? <Bars label="Problems now" rows={rows.slice(0, 8).map((r) => ({ label: r.title, v: Number(r.count), href: "/it/issues" }))} />
            : <p className="text-[14px] text-cx-text-2">{issues.missing ? "Not available yet." : issues.error ?? "Nothing needs a look right now."}</p>}
        </Card>
      </div>
    </>
  );
}
