import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty } from "@/components/ui";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

type Def = { key: string; title: string; section: string; about: string };

export default async function Reports() {
  const ctx = await getCtx();
  const { data } = await loose(ctx.db).rpc("report_list", { p_org: ctx.org.id });
  const list = (data ?? []) as Def[];
  const sections = ["People", "Time", "Pay"].filter((s) => list.some((d) => d.section === s));
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" sub="Each report has filters and a download. Downloads are logged." />
      {list.length ? sections.map((s) => (
        <Section key={s} title={s} flush>
          <ul className="divide-y divide-cx-line">
            {list.filter((d) => d.section === s).map((d) => (
              <li key={d.key}>
                <Link href={`/reports/${d.key}`} className="block px-5 py-3 hover:bg-cx-raised">
                  <p className="text-[14px] font-medium text-cx-text">{d.title}</p>
                  <p className="text-[13px] text-cx-muted">{d.about}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )) : <Section><Empty>No reports are open to your role.</Empty></Section>}
    </div>
  );
}
