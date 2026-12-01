import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { kbGet, isCode, isSlug } from "@/lib/kb";
import { ArticleBody } from "@/components/article-body";
import { ArticleFeedback } from "@/components/article-feedback";
import { fmtDate } from "@/lib/format";
import { Toaster } from "@/components/action-form";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ code: string; slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  // the title comes from the slug here, so the page itself is read once
  return { title: slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()).slice(0, 80) };
}

export default async function Article({ params }: { params: Promise<{ code: string; slug: string }> }) {
  const { code, slug } = await params;
  if (!isCode(code) || !isSlug(slug)) notFound();
  const a = await kbGet(code, slug);
  if (!a) notFound();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <Link href={`/help/${code}`} className="text-[15px] font-semibold">{a.org_name}</Link>
        <span className="ml-2 text-[13px] text-white/60">Help articles</span>
      </header>
      <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-8">
        <p className="text-[13px]"><Link href={`/help/${code}/kb`} className="font-medium text-cx-link hover:underline">All articles</Link>{a.category && <span className="text-cx-muted"> / {a.category}</span>}</p>
        <h1 className="mt-2 text-[26px] font-semibold leading-9 text-cx-text">{a.title}</h1>
        <p className="mt-1 text-[12.5px] text-cx-muted">Updated {fmtDate(a.updated_at)}</p>
        <div className="mt-5"><ArticleBody body={a.body} /></div>
        <ArticleFeedback code={code} slug={a.slug} />
        {a.related.length > 0 && (
          <section className="mt-8">
            <h2 className="text-[15px] font-semibold text-cx-text">Related</h2>
            <ul className="mt-2 space-y-1 text-[14px]">{a.related.map((r) => <li key={r.slug}><Link href={`/help/${code}/kb/${r.slug}`} className="font-medium text-cx-link hover:underline">{r.title}</Link></li>)}</ul>
          </section>
        )}
        {a.form_open && <p className="mt-8 text-[13.5px] text-cx-text-2">Still need help? <Link href={`/help/${code}`} className="font-medium text-cx-link hover:underline">Ask us</Link>.</p>}
      </main>
      <Toaster />
    </div>
  );
}
