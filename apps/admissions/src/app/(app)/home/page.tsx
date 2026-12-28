import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { dashboardOf, type DashQuery } from "@/lib/dashboard";
import { Dashboard } from "@/components/dash/dashboard";
import { YearPicker } from "@/components/year-picker";
import { onPhone } from "@/phone/on-phone";
import { PhoneHome } from "@/phone/home/home";
import { Section, linkCls } from "@/components/ui";

export const metadata = { title: "Home" };
export const dynamic = "force-dynamic";

// The admissions office's start page: this cycle's numbers, where enquiries come from, and who to call next.
export default async function Home({ searchParams }: { searchParams: Promise<DashQuery> }) {
  const ctx = await getCtx();
  const [d, programmes, team, phone] = await Promise.all([
    dashboardOf(ctx, await searchParams), programmesOf(ctx),
    ctx.isHead ? loose(ctx.db).from("lead").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id) : Promise.resolve({ count: 1 }),
    onPhone(),
  ]);
  const steps = ctx.isHead && !team.count ? [
    { done: programmes.length > 0, text: "Add the programmes you admit to", href: "/setup/programmes" },
    { done: false, text: "Add your counsellors", href: "/settings/team" },
    { done: false, text: "Put the enquiry form on your website, or import a list", href: "/setup/form" },
  ] : [];
  return (
    <div>
      {steps.length > 0 && (
        <div className="mb-5"><Section title="Getting started">
          <ol className="space-y-2.5 text-[13.5px]">
            {steps.map((s) => (
              <li key={s.href} className="flex items-center gap-2.5">
                <span aria-hidden="true" className={`inline-block h-4 w-4 rounded-full border ${s.done ? "border-[#16a765] bg-[#16a765]" : "border-cx-line-strong"}`} />
                {s.done ? <span className="text-cx-muted line-through">{s.text}</span> : <Link href={s.href} className={linkCls}>{s.text}</Link>}
              </li>
            ))}
          </ol>
        </Section></div>
      )}
      {d && (phone ? <PhoneHome d={d} canAdd={ctx.isCounsellor} head={ctx.isHead} year={<YearPicker />} /> : <Dashboard d={d} canAdd={ctx.isCounsellor} head={ctx.isHead} year={<YearPicker />} />)}
    </div>
  );
}
