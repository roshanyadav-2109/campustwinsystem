import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";
import { MapWorld, type MapRow } from "@/components/map-world";

export const metadata = { title: "Directory" };
const PAGE = 50;

type Row = {
  id: number; full_name: string; batch_year: number | null; programme: string | null; campus: string | null; headline: string | null; photo_key: string | null;
  city: string | null; country: string | null; industry: string | null; company: string | null; job_title: string | null; higher_studies: string | null;
  skills: string[]; linkedin_url: string | null; total: number;
};
type Facets = Record<string, { k: string; n: number }[]>;

// The directory is one database function (alum.directory_v2): it returns only what each person's privacy choices allow the viewer to see,
// and searching a hidden field finds nothing. Facet and map cells under 5 people are left out unless you work in the alumni office.
export default async function Directory({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { db, org, isStaff } = await requireSetUp();
  const sp = await searchParams;
  const clean = (v?: string) => (v ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  const f = { q: clean(sp.q), city: clean(sp.city), programme: clean(sp.programme), campus: clean(sp.campus), country: clean(sp.country), company: clean(sp.company), industry: clean(sp.industry), skill: clean(sp.skill) };
  const batch = /^\d{4}$/.test(sp.batch ?? "") ? Number(sp.batch) : null;
  const page = Math.max(1, Number(sp.page) || 1);
  const view = sp.view === "map" ? "map" : "list";
  const l = loose(db);

  const keep = (extra: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, batch, ...extra })) if (v !== null && v !== "" && v !== undefined) p.set(k, String(v));
    return `/directory?${p}`;
  };

  if (view === "map") {
    const { data: map } = await l.rpc("directory_map", { p_org: org.id });
    return (
      <div>
        <PageHeader title="Directory" sub="Where alumni live"><Link href="/directory" className={btnGhost}>List</Link></PageHeader>
        <MapWorld rows={(map ?? []) as MapRow[]} small={isStaff} />
      </div>
    );
  }

  const [{ data: rows }, { data: facets }] = await Promise.all([
    l.rpc("directory_v2", {
      p_org: org.id, p_q: f.q || null, p_batch: batch, p_programme: f.programme || null, p_campus: f.campus || null, p_city: f.city || null,
      p_country: f.country || null, p_company: f.company || null, p_industry: f.industry || null, p_skill: f.skill || null, p_limit: PAGE, p_offset: (page - 1) * PAGE,
    }),
    page === 1 ? l.rpc("directory_facets", { p_org: org.id }) : Promise.resolve({ data: null }),
  ]);
  const list = (rows ?? []) as Row[];
  const total = Number(list[0]?.total ?? 0);
  const fc = (facets ?? {}) as Facets;
  const filtered = !!(f.q || batch || f.city || f.programme || f.campus || f.country || f.company || f.industry || f.skill);
  const chips: { dim: string; param: string; label: string }[] = [
    { dim: "batch", param: "batch", label: "Batch" }, { dim: "programme", param: "programme", label: "Course" }, { dim: "campus", param: "campus", label: "Campus" },
    { dim: "country", param: "country", label: "Country" }, { dim: "industry", param: "industry", label: "Industry" },
  ];

  const chipRows = chips.filter((c) => fc[c.dim]?.length).map((c) => (
    <div key={c.dim} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12.5px]">
      <span className="w-16 text-cx-faint">{c.label}</span>
      {fc[c.dim].slice(0, 12).map((x) => <Link key={x.k} href={keep({ [c.param]: x.k, page: null })} className="text-cx-link hover:underline">{x.k} <span className="text-cx-faint">{x.n}</span></Link>)}
    </div>
  ));

  return (
    <div>
      <PageHeader title="Directory" keep sub={`${total} alumni${filtered ? " match" : ""}`}><Link href="/directory?view=map" className={btnGhost}>Map</Link></PageHeader>
      <form className="mb-3 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
        <label htmlFor="q" className="sr-only">Name, company or course</label>
        <input id="q" name="q" defaultValue={f.q} placeholder="Name, company or course" type="search" enterKeyHint="search" className={`${inputBase} col-span-2 w-full sm:w-60`} />
        <label htmlFor="batch" className="sr-only">Batch</label>
        <input id="batch" name="batch" defaultValue={batch ?? ""} placeholder="Batch, e.g. 2016" inputMode="numeric" className={`${inputBase} w-full sm:w-32`} />
        <label htmlFor="city" className="sr-only">City</label>
        <input id="city" name="city" defaultValue={f.city} placeholder="City" className={`${inputBase} w-full sm:w-32`} />
        <label htmlFor="company" className="sr-only">Company</label>
        <input id="company" name="company" defaultValue={f.company} placeholder="Company" className={`${inputBase} w-full sm:w-36`} />
        <label htmlFor="skill" className="sr-only">Skill</label>
        <input id="skill" name="skill" defaultValue={f.skill} placeholder="Skill" className={`${inputBase} w-full sm:w-32`} />
        <button className={`${btnGhost} w-full sm:w-auto`}>Search</button>
        {filtered && <Link href="/directory" className="text-[13px] text-cx-muted hover:underline">Clear</Link>}
      </form>
      {chips.some((c) => fc[c.dim]?.length) && (
        <>
          <div className="mb-3 hidden space-y-1.5 sm:block">{chipRows}</div>
          <details className="mb-3 sm:hidden">
            <summary className="cursor-pointer text-[13px] font-medium text-cx-link">More filters</summary>
            <div className="mt-2 space-y-1.5">{chipRows}</div>
          </details>
        </>
      )}
      <Section flush>
        {list.length ? (
          <ul className="divide-y divide-cx-line">
            {list.map((m) => (
              <li key={m.id} className="flex items-start gap-3.5 px-5 py-3">
                {m.photo_key
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={`/api/files?kind=photo&member=${m.id}`} alt="" width={40} height={40} loading="lazy" className="h-10 w-10 shrink-0 rounded-full border border-cx-line object-cover" />
                  : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cx-line bg-cx-raised text-[14px] font-semibold text-cx-muted">{m.full_name.slice(0, 1)}</span>}
                <div className="min-w-0 flex-1 text-[14px]">
                  <Link href={`/directory/${m.id}`} className={linkCls}>{m.full_name}</Link>
                  <span className="text-cx-muted">{m.batch_year ? `, batch of ${m.batch_year}` : ""}{m.programme ? `, ${m.programme}` : ""}</span>
                  {(m.headline || m.job_title || m.company) && <div className="truncate text-cx-text-2">{m.headline ?? [m.job_title, m.company].filter(Boolean).join(", ")}</div>}
                  <div className="text-[12.5px] text-cx-muted"><span className="sm:hidden">{m.city}</span><span className="hidden sm:inline">{[m.city, m.country && m.country !== "India" ? m.country : null, m.industry].filter(Boolean).join(", ")}</span></div>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>{filtered ? "Nobody matches." : "Nobody is listed yet."}</Empty>}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>{(page - 1) * PAGE + 1} to {Math.min(page * PAGE, total)} of {total}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={keep({ page: page - 1 })} className={btnGhost}>Previous</Link>}
              {page * PAGE < total && <Link href={keep({ page: page + 1 })} className={btnGhost}>Next</Link>}
            </span>
          </div>
        )}
      </Section>
    </div>
  );
}
