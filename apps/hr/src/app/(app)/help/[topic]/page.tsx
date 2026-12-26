import Link from "next/link";
import { notFound } from "next/navigation";
import { topicById, TOPICS } from "@/lib/help";
import { getCtx } from "@/lib/context";
import { menuFor, settingsGroups } from "@/lib/nav";
import { PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ topic: string }> }) {
  const { topic } = await params;
  return { title: `Help: ${topicById(topic)?.title ?? ""}` };
}

export default async function HelpTopic({ params }: { params: Promise<{ topic: string }> }) {
  const { topic } = await params;
  const t = topicById(topic);
  if (!t) notFound();
  // the link shows only when the page is in this person's own menu or settings
  const ctx = await getCtx(), menu = menuFor(ctx);
  const mine = new Set([...menu.areas, ...menu.groups.flatMap((g) => g.areas)].flatMap((a) => a.pages).concat(settingsGroups(ctx).flatMap((g) => g.pages)).map((p) => p.href));
  if (ctx.isAdmin) mine.add("/settings");
  const here = t.paths.find((p) => mine.has(p));
  return (
    <div className="max-w-[760px] space-y-4">
      <PageHeader title={t.title} sub={<Link href="/help" className="text-cx-link hover:underline">All help</Link>}>
        {here && <Link href={here} className="text-[13px] font-medium text-cx-link hover:underline">Go to this page</Link>}
      </PageHeader>
      <Section>
        <p className="text-[14.5px] text-cx-text">{t.intro}</p>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-[14px] text-cx-text-2">
          {t.steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
        {t.who && <p className="mt-4 text-[13.5px] text-cx-text-2"><b className="font-medium text-cx-text">Who: </b>{t.who}</p>}
        {t.tips && (
          <ul className="mt-4 list-disc space-y-1.5 pl-5 text-[13.5px] text-cx-muted">
            {t.tips.map((s) => <li key={s}>{s}</li>)}
          </ul>
        )}
      </Section>
      <p className="text-[13px] text-cx-muted">
        More: {TOPICS.filter((x) => x.id !== t.id).slice(0, 6).map((x, i, a) => (
          <span key={x.id}><Link href={`/help/${x.id}`} className="text-cx-link hover:underline">{x.title}</Link>{i < a.length - 1 ? ", " : ""}</span>
        ))}
      </p>
    </div>
  );
}
