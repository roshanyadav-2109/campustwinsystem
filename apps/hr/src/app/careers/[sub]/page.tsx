import Link from "next/link";
import { notFound } from "next/navigation";
import { employmentLabel, fmtDate } from "@/lib/format";
import { CareersFrame, loadCareers } from "./frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Careers" };

export default async function Careers({ params }: { params: Promise<{ sub: string }> }) {
  const sub = (await params).sub.toLowerCase();
  const page = await loadCareers(sub);
  if (!page) notFound();
  return (
    <CareersFrame page={page} sub={sub}>
      <h1 className="text-[24px] font-semibold text-cx-text">Work with {page.name}</h1>
      {page.intro && <p className="mt-2 whitespace-pre-line text-[14px] text-cx-text-2">{page.intro}</p>}
      <div className="mt-6 divide-y divide-cx-line overflow-hidden rounded-[10px] border border-cx-line bg-cx-card">
        {page.openings.length ? page.openings.map((o) => (
          <Link key={o.id} href={`/careers/${sub}/${o.id}`} className="block px-5 py-4 transition-colors hover:bg-cx-raised">
            <p className="text-[15px] font-medium text-cx-text">{o.title}</p>
            <p className="mt-0.5 text-[13px] text-cx-muted">
              {[o.department, o.location, employmentLabel(o.type), o.closes_on ? `apply by ${fmtDate(o.closes_on)}` : null].filter(Boolean).join(" · ")}
            </p>
          </Link>
        )) : <p className="px-5 py-10 text-center text-[13.5px] text-cx-muted">There are no open posts right now. Please check again soon.</p>}
      </div>
      <p className="mt-5 text-[13px] text-cx-muted">Already applied? <Link href={`/careers/${sub}/status`} className="text-cx-link hover:underline">Check your application</Link></p>
    </CareersFrame>
  );
}
