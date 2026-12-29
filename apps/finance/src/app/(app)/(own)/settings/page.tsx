import Link from "next/link";
import { redirect } from "next/navigation";
import { getItCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { settingsFor } from "@/lib/nav";
import { PageHeader, Section } from "@/components/ui";
import { Pic } from "@/components/pic";
import { picOf } from "@/lib/pictures";
import type { FeeEdition } from "@/lib/fees";

export const metadata = { title: "Settings" };

// Every set-up page this person may open, by group. Each page checks the role again itself.
export default async function Settings() {
  const ctx = await getItCtx();
  if (ctx.itOnly) redirect("/it");
  const { data: ed } = ctx.feesReady ? await loose(ctx.db).rpc("fee_edition", { p_org: ctx.org.id }) : { data: null };
  const groups = settingsFor(ctx, (ed ?? null) as FeeEdition | null);
  return (
    <div>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        {groups.map((g) => (
          <Section key={g.name} title={g.name}>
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
