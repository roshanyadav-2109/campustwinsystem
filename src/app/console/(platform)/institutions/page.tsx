import { can, isAssigned, requirePerm } from "@/lib/support";
import Link from "next/link";
import { InstitutionsTable } from "@/components/console/institutions-table";
import { institutionRows } from "@/lib/console/institutions";
import { wwwAddressesLater } from "@/lib/console/www-addresses";
import { ZoneHeader } from "@/components/console/table";
import { btnPrimary } from "@/components/console/ui";

// Owner / Admin: every institution, each opening its workspace. Customer success / Onboarding: only theirs. Support and
// Read-only: names, type, plan and status only, no workspace (1001).
export default async function InstitutionsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const u = await requirePerm("inst.list");
  wwwAddressesLater(false);
  let rows = await institutionRows();
  if (u.scoped) {
    const mine = (await Promise.all(rows.map(async (r) => (r.kind !== "university" && (await isAssigned(u.email, r.id)) ? r : null)))).filter((r): r is typeof rows[number] => !!r);
    rows = mine;
  } else if (!can(u, "inst.all")) rows = rows.map((r) => ({ ...r, href: "" }));
  return (
    <div>
      <ZoneHeader title="Institutions" />
      {can(u, "inst.manage") && <div className="mb-3"><Link href="/console/new" className={btnPrimary}>New institution</Link></div>}
      <InstitutionsTable rows={rows} initialQuery={q ?? ""} />
    </div>
  );
}
