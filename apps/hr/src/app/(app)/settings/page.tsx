import Link from "next/link";
import { redirect } from "next/navigation";
import { requireItOrAdmin } from "@/lib/context";
import { settingsGroups } from "@/lib/nav";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Settings" };

// Every set-up page in one place, in plain groups. Leave types, shifts and salary set-up are tabs of their own areas.
export default async function Settings() {
  const ctx = await requireItOrAdmin();
  if (!ctx.isAdmin) redirect("/settings/roles");
  return (
    <div className="max-w-[1040px]">
      <PageHeader title="Settings" />
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {settingsGroups(ctx).map((g) => (
          <section key={g.label}>
            <h2 className="mb-1.5 text-[15px] font-semibold text-cx-text">{g.label}</h2>
            <ul>
              {g.pages.map((p) => (
                <li key={p.href}><Link href={p.href} className="-mx-2.5 block rounded-[8px] px-2.5 py-2 text-[14px] text-cx-text-2 hover:bg-cx-raised hover:text-cx-text">{p.label}</Link></li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
