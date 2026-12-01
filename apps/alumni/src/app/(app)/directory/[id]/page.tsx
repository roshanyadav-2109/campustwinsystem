import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, linkCls } from "@/components/ui";

export const metadata = { title: "Alumnus" };

type P = {
  id: number; full_name: string; batch_year: number | null; programme: string | null; campus: string | null; batch_label: string | null; headline: string | null; photo_key: string | null;
  city: string | null; country: string | null; industry: string | null; work_mode: string | null; company: string | null; job_title: string | null; higher_studies: string | null;
  skills: string[]; linkedin_url: string | null; bio: string | null; links: Record<string, string>; is_me: boolean;
  career: { id: number; company: string; title: string | null; city: string | null; from_date: string | null; to_date: string | null; is_current: boolean }[];
  study: { id: number; institution: string; course: string | null; year: number | null }[];
};

// One alumnus as the viewer may see them. The database leaves out every field their privacy choices hide, and never returns email or phone.
export default async function Alumnus({ params }: { params: Promise<{ id: string }> }) {
  const { db, org, isStaff } = await requireSetUp();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { data } = await loose(db).rpc("profile_view", { p_org: org.id, p_member: Number(id) });
  const p = data as P | null;
  if (!p) notFound();
  const safe = (u: string) => (/^https:\/\//.test(u) ? u : null);
  return (
    <div>
      <PageHeader title={p.full_name} sub={[p.batch_year && `Batch of ${p.batch_year}`, p.programme, p.campus].filter(Boolean).join(", ")}>
        {p.is_me ? <Link href="/profile" className={linkCls}>Edit my profile</Link> : isStaff ? <Link href={`/office/alumni/${p.id}`} className={linkCls}>Open the record</Link> : null}
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section>
            <div className="flex items-start gap-4">
              {p.photo_key
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={`/api/files?kind=photo&member=${p.id}`} alt="" width={80} height={80} className="h-20 w-20 shrink-0 rounded-full border border-cx-line object-cover" />
                : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border border-cx-line bg-cx-raised text-[26px] font-semibold text-cx-muted">{p.full_name.slice(0, 1)}</span>}
              <div className="min-w-0 text-[14px] leading-6 text-cx-text-2">
                {p.headline && <p className="text-[15px] font-medium text-cx-text">{p.headline}</p>}
                {(p.job_title || p.company) && <p>{[p.job_title, p.company].filter(Boolean).join(", ")}</p>}
                <p className="text-cx-muted">{[p.city, p.country, p.industry, p.work_mode].filter(Boolean).join(", ")}</p>
                {p.higher_studies && <p className="text-cx-muted">Studied: {p.higher_studies}</p>}
              </div>
            </div>
            {p.bio && <p className="mt-4 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{p.bio}</p>}
            {!!p.skills?.length && <p className="mt-3 text-[13px] text-cx-muted">Skills: {p.skills.join(", ")}</p>}
          </Section>
          {!!p.career?.length && (
            <Section title="Career" flush>
              <ul className="divide-y divide-cx-line">
                {p.career.map((c) => (
                  <li key={c.id} className="px-5 py-2.5 text-[14px]"><span className="font-medium text-cx-text">{c.title ? `${c.title}, ` : ""}{c.company}</span>
                    <span className="block text-[12.5px] text-cx-muted">{[c.city, `${c.from_date ? fmtDate(c.from_date) : ""}${c.is_current ? " to now" : c.to_date ? ` to ${fmtDate(c.to_date)}` : ""}`.trim()].filter(Boolean).join(", ")}</span></li>
                ))}
              </ul>
            </Section>
          )}
          {!!p.study?.length && (
            <Section title="Studies after their course" flush>
              <ul className="divide-y divide-cx-line">{p.study.map((s) => <li key={s.id} className="px-5 py-2.5 text-[14px] text-cx-text">{[s.course, s.institution, s.year].filter(Boolean).join(", ")}</li>)}</ul>
            </Section>
          )}
        </div>
        <Section title="Links">
          <ul className="space-y-1.5 text-[14px]">
            {p.linkedin_url && safe(p.linkedin_url) && <li><a href={p.linkedin_url} target="_blank" rel="noreferrer noopener" className={linkCls}>LinkedIn</a></li>}
            {Object.entries(p.links ?? {}).filter(([, u]) => safe(u)).map(([k, u]) => <li key={k}><a href={u} target="_blank" rel="noreferrer noopener" className={linkCls}>{k[0].toUpperCase() + k.slice(1)}</a></li>)}
            {!p.linkedin_url && !Object.keys(p.links ?? {}).length && <li className="text-cx-muted">No links shared.</li>}
          </ul>
          <p className="mt-4 text-[12px] text-cx-faint">Contact details are shared only if this person has chosen to.</p>
        </Section>
      </div>
    </div>
  );
}
