import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { TOPICS } from "@/lib/help";
import { PageHeader, Section } from "@/components/ui";

export const metadata = { title: "Help" };
export const dynamic = "force-dynamic";

type Person = { role: string; name: string; email: string | null };

export default async function Help() {
  const ctx = await getCtx();
  const { data } = await loose(ctx.db).rpc("who_to_contact", { p_org: ctx.org.id });
  const people = (data ?? []) as Person[];
  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader title="Help" sub="Short answers in plain language, one page for each part of Eternity HR." />

      <Section title="Who to contact" desc="For questions about your pay, leave or records.">
        {people.length ? (
          <ul className="divide-y divide-cx-line text-[14px]">
            {people.map((p, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span><span className="font-medium text-cx-text">{p.name}</span> <span className="text-cx-muted">{p.role}</span></span>
                {p.email && <a href={`mailto:${p.email}`} className="text-cx-link hover:underline">{p.email}</a>}
              </li>
            ))}
          </ul>
        ) : <p className="text-[14px] text-cx-muted">Ask the person who invited you to {ctx.brand.name}.</p>}
      </Section>

      <Section title="Topics" flush>
        <ul className="divide-y divide-cx-line">
          {TOPICS.map((t) => (
            <li key={t.id}>
              <Link href={`/help/${t.id}`} className="block px-5 py-3 hover:bg-cx-raised">
                <p className="text-[14px] font-medium text-cx-text">{t.title}</p>
                <p className="text-[13px] text-cx-muted">{t.intro}</p>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
