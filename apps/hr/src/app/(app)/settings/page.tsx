import Link from "next/link";
import { redirect } from "next/navigation";
import { requireItOrAdmin } from "@/lib/context";
import { settingsGroups } from "@/lib/nav";
import { PageHeader, Section } from "@/components/ui";
import { Pic } from "@/components/pic";
import { picOf } from "@/lib/pictures";

export const metadata = { title: "Settings" };

// Every set-up page in one place, in plain groups. Leave types, shifts and salary set-up are tabs of their own areas.
export default async function Settings() {
  const ctx = await requireItOrAdmin();
  if (!ctx.isAdmin) redirect("/settings/roles");
  return (
    <div>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        {settingsGroups(ctx).map((g) => (
          <Section key={g.label} title={g.label}>
            <ul className="grid gap-1 sm:grid-cols-2">
              {g.pages.map((p) => (
                <li key={p.href}><Link href={p.href} className="-mx-2 flex min-h-[54px] items-center gap-3.5 rounded-lg px-2 text-[14px] hover:bg-cx-hover"><Pic name={picOf(p.href)} size={38} />{p.label}</Link></li>
              ))}
            </ul>
          </Section>
        ))}
      </div>
    </div>
  );
}
