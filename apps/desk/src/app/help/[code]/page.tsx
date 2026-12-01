import Link from "next/link";
import { notFound } from "next/navigation";
import { publicDb, isCode } from "@/lib/public";
import { inputCls } from "@/components/ui";
import type { TypeSpec } from "@/lib/forms";

export const metadata = { title: "Help" };
export const dynamic = "force-dynamic";

const AUD: [string, string][] = [["", "Everyone"], ["student", "Students"], ["parent", "Parents"], ["staff", "Staff"]];

// An organisation's public help page: answers first, then the kinds of request people can raise.
export default async function Help({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ q?: string; a?: string; for?: string }> }) {
  const { code } = await params;
  if (!isCode(code)) notFound();
  const sp = await searchParams;
  const aud = ["student", "parent", "staff"].includes(sp.for ?? "") ? sp.for! : "";
  const db = publicDb();
  const { data: info } = await db.rpc("portal_info", { p_code: code, p_audience: aud || null });
  const pi = info as { org_id: string; name: string; colour: string; form_open: boolean; types: TypeSpec[] } | null;
  if (!pi) notFound();
  const q = (sp.q ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  let aq = db.from("article").select("id, title, body").eq("org_id", pi.org_id).eq("published", true).eq("audience", "public").order("updated_at", { ascending: false }).limit(20);
  for (const w of q.split(/\s+/).filter((x) => x.length > 1).slice(0, 6)) aq = aq.or(`title.ilike.%${w}%,body.ilike.%${w}%`);
  const { data: articles } = await aq;
  const open = Number(sp.a) || null;
  const types = pi.types;
  const bar = /^#[0-9a-fA-F]{6}$/.test(pi.colour) ? pi.colour : "#111827";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center px-4 text-white" style={{ backgroundColor: bar }}>
        <span className="text-[15px] font-semibold">{pi.name}</span>
        <span className="ml-2 text-[13px] text-white/70">Help</span>
      </header>
      <main className="mx-auto grid w-full max-w-[1100px] gap-8 px-4 pb-16 pt-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        <section>
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">How can we help?</h1>
          <form className="mt-3 flex gap-2">
            {aud && <input type="hidden" name="for" value={aud} />}
            <label htmlFor="q" className="sr-only">Search the answers</label>
            <input id="q" name="q" defaultValue={q} placeholder="Search the answers, e.g. fee receipt" className={inputCls} />
            <button className="inline-flex h-8 shrink-0 items-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text hover:bg-cx-raised">Search</button>
          </form>
          <ul className="mt-4 divide-y divide-cx-line overflow-hidden rounded-[10px] border border-cx-line bg-cx-card">
            {(articles ?? []).length ? articles!.map((a) => (
              <li key={a.id}>
                <details open={open === a.id} className="group px-5 py-3">
                  <summary className="cursor-pointer list-none text-[14.5px] font-medium text-cx-text marker:hidden">{a.title}</summary>
                  <p className="mt-2 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{a.body}</p>
                </details>
              </li>
            )) : <li className="px-5 py-8 text-center text-[13.5px] text-cx-muted">{q ? "No answers match. Ask us instead." : "No answers published yet."}</li>}
          </ul>
        </section>

        <section className="lg:pt-10">
          <h2 className="text-[16px] font-semibold text-cx-text">Ask us</h2>
          {!pi.form_open ? (
            <p className="mt-3 rounded-[10px] border border-cx-line bg-cx-card p-5 text-[14px] text-cx-text-2">Requests are not being taken here at the moment.</p>
          ) : (
            <>
              <nav aria-label="Who is asking" className="mt-2 flex flex-wrap gap-1 text-[13px]">
                {AUD.map(([v, l]) => (
                  <Link key={v} href={`/help/${code}${v ? `?for=${v}` : ""}`} className={`rounded-md border px-2.5 py-1 ${aud === v ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>{l}</Link>
                ))}
              </nav>
              <ul className="mt-3 divide-y divide-cx-line overflow-hidden rounded-[10px] border border-cx-line bg-cx-card">
                {types.map((t) => (
                  <li key={t.id}>
                    <Link href={`/help/${code}/new?type=${t.id}`} className="block px-5 py-3 hover:bg-cx-raised">
                      <span className="text-[14.5px] font-medium text-cx-text">{t.name}</span>
                      {t.description && <span className="mt-0.5 block text-[13px] text-cx-muted">{t.description}</span>}
                    </Link>
                  </li>
                ))}
                {!types.length && (
                  <li><Link href={`/help/${code}/new`} className="block px-5 py-3 text-[14.5px] font-medium text-cx-text hover:bg-cx-raised">Send us a request</Link></li>
                )}
              </ul>
              <p className="mt-3 text-[12px] leading-5 text-cx-faint">You get a private link and a reference number to follow your request and reply. Keep them safe.</p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
