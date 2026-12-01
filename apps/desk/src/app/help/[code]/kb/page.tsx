import Link from "next/link";
import { notFound } from "next/navigation";
import { kbList, isCode } from "@/lib/kb";
import { inputCls } from "@/components/ui";
import { Toaster } from "@/components/action-form";

export const metadata = { title: "Help articles" };
export const dynamic = "force-dynamic";

// Public knowledge base: search and browse the published answers of one organisation.
export default async function Kb({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ q?: string; c?: string }> }) {
  const { code } = await params;
  if (!isCode(code)) notFound();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const cat = /^\d{1,10}$/.test(sp.c ?? "") ? Number(sp.c) : null;
  const d = await kbList(code, q || null, cat);
  if (!d) notFound();
  const chip = (on: boolean) => `rounded-full border px-3 py-1 ${on ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong text-cx-text-2 hover:bg-cx-raised"}`;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <Link href={`/help/${code}`} className="text-[15px] font-semibold">{d.org_name}</Link>
        <span className="ml-2 text-[13px] text-white/60">Help articles</span>
      </header>
      <main className="mx-auto w-full max-w-[860px] px-4 pb-16 pt-8">
        <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Help articles</h1>
        <form className="mt-3 flex gap-2">
          <label htmlFor="q" className="sr-only">Search the answers</label>
          <input id="q" name="q" defaultValue={q} maxLength={100} placeholder="Search, e.g. fee receipt" className={inputCls} />
          {cat && <input type="hidden" name="c" value={cat} />}
          <button className="inline-flex h-8 shrink-0 items-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text hover:bg-cx-raised">Search</button>
        </form>
        {d.categories.length > 0 && (
          <nav aria-label="Topics" className="mt-3 flex flex-wrap gap-2 text-[13px]">
            <Link href={`/help/${code}/kb${q ? `?q=${encodeURIComponent(q)}` : ""}`} className={chip(!cat)}>All</Link>
            {d.categories.map((c) => (
              <Link key={c.id} href={`/help/${code}/kb?c=${c.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={chip(cat === c.id)}>{c.name}</Link>
            ))}
          </nav>
        )}
        <ul className="mt-4 divide-y divide-cx-line overflow-hidden rounded-[10px] border border-cx-line bg-cx-card">
          {d.articles.length ? d.articles.map((a) => (
            <li key={a.id}>
              <Link href={`/help/${code}/kb/${a.slug}`} className="block px-5 py-3 hover:bg-cx-raised">
                <span className="text-[14.5px] font-medium text-cx-text">{a.title}</span>
                {a.category && <span className="ml-2 text-[12px] text-cx-muted">{a.category}</span>}
                <span className="mt-0.5 block text-[13px] text-cx-muted">{a.excerpt}</span>
              </Link>
            </li>
          )) : <li className="px-5 py-8 text-center text-[13.5px] text-cx-muted">{q ? "No answers match. Ask us instead." : "No answers published yet."}</li>}
        </ul>
        {d.form_open && <p className="mt-5 text-[13.5px] text-cx-text-2">Did not find it? <Link href={`/help/${code}`} className="font-medium text-cx-link hover:underline">Ask us</Link>.</p>}
      </main>
      <Toaster />
    </div>
  );
}
