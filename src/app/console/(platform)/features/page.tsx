import { redirect } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { requirePerm } from "@/lib/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { featureAccounts } from "@/lib/console/features";
import { SearchForm, ZoneHeader } from "@/components/console/table";
import { EmptyState } from "@/components/console/ui";

export const metadata = { title: "Features" };

// Choose the institution whose features to set (1181). ?school= or ?university= comes from that institution's own Settings page.
export default async function FeaturesPage({ searchParams }: { searchParams: Promise<{ q?: string; school?: string; university?: string }> }) {
  const { q = "", school, university } = await searchParams;
  const u = await requirePerm("features.view");
  if (school || university) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any;
    const { data } = university
      ? await admin.from("university").select("org_id, name").eq("id", Number(university)).maybeSingle()
      : await admin.from("school").select("org_id, name").eq("id", Number(school)).maybeSingle();
    const { data: org } = data?.org_id ? await admin.schema("core").from("organisation").select("account_id, name").eq("id", data.org_id).maybeSingle() : { data: null };
    if (org?.account_id) redirect(`/console/features/${org.account_id}?place=${encodeURIComponent(org.name)}`);
  }
  const all = await featureAccounts(u.email);
  const rows = all.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div>
      <ZoneHeader title="Features" />
      <div className="mb-3 max-w-[360px]"><SearchForm action="/console/features" defaultValue={q} placeholder="Search institutions" /></div>
      {rows.length === 0 ? <EmptyState title={all.length ? "No institution matches" : "No institutions yet"} body="" /> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((a) => (
            <li key={a.id}>
              <Link href={`/console/features/${a.id}`} className="block h-full rounded-[10px] border border-cx-line bg-cx-card px-5 py-4 transition-colors hover:border-cx-text">
                <span className="block text-[15px] font-semibold text-cx-text">{a.name}</span>
                <span className="mt-1.5 block text-[13px] leading-5 text-cx-muted">{a.products.map((p) => p.replace("Eternity ", "")).join(", ")}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
