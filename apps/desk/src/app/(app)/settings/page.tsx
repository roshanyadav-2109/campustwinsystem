import Link from "next/link";
import { requireSettingsShell } from "@/lib/context";
import { SETTINGS } from "@/lib/nav";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Settings" };

// Everything that is set up once, grouped, each page listed once. People see only what they may open.
export default async function Settings() {
  const ctx = await requireSettingsShell();
  const groups = SETTINGS.map((g) => ({ ...g, items: g.items.filter((i) => i.show(ctx)) })).filter((g) => g.items.length);
  return (
    <div>
      <PageHeader title="Settings" />
      {!ctx.setUp && <p className="mb-5 text-[13.5px] text-cx-text-2">The help desk is not started yet. {ctx.isAdmin ? <Link href="/home" className="font-medium text-cx-link hover:underline">Start it</Link> : "The account owner or a desk admin starts it from Home."} The other settings open after that.</p>}
      <div className="gap-x-10 sm:columns-2 xl:columns-3">
        {groups.map((g) => (
          <section key={g.title} className="mb-8 break-inside-avoid">
            <h2 className="mb-1 px-3 text-[15px] font-semibold text-cx-text">{g.title}</h2>
            <ul>
              {g.items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} className="block rounded-[9px] px-3 py-2 hover:bg-[#f3f4f6]">
                    <span className="block text-[14px] text-cx-text">{i.label}</span>
                    <span className="block text-[12.5px] leading-5 text-cx-muted">{i.what}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
