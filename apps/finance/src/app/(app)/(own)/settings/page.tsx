import Link from "next/link";
import { redirect } from "next/navigation";
import { getItCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { settingsFor } from "@/lib/nav";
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
      <h1 className="sr-only">Settings</h1>
      <div className="columns-1 gap-x-12 sm:columns-2 xl:columns-3">
        {groups.map((g) => (
          <section key={g.name} className="mb-8 break-inside-avoid">
            <h2 className="mb-1 px-3 text-[15px] font-semibold text-cx-text">{g.name}</h2>
            <ul>
              {g.pages.map((p) => (
                <li key={p.href}><Link href={p.href} className="block rounded-[9px] px-3 py-2 text-[14px] text-cx-text-2 hover:bg-[#f3f4f6] hover:text-cx-text">{p.label}</Link></li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
