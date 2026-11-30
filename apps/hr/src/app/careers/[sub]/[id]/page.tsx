import Link from "next/link";
import { notFound } from "next/navigation";
import { employmentLabel, fmtDate } from "@/lib/format";
import { CareersFrame, loadCareers } from "../frame";
import { ApplyForm } from "./apply-form";
import { serviceClient } from "@/lib/service";
import { cleanSrc, type PublicForm } from "@/lib/apply-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Apply" };

export default async function Post({ params, searchParams }: { params: Promise<{ sub: string; id: string }>; searchParams: Promise<{ src?: string }> }) {
  const { sub: raw, id } = await params;
  const sub = raw.toLowerCase();
  if (!/^\d+$/.test(id)) notFound();
  const page = await loadCareers(sub, Number(id));
  const o = page?.openings[0];
  if (!page || !o) notFound();
  const src = cleanSrc((await searchParams).src);
  const { data: form } = await serviceClient("hr").rpc("public_form", { p_sub: sub, p_opening: o.id });
  return (
    <CareersFrame page={page} sub={sub}>
      <Link href={`/careers/${sub}`} className="text-[13px] text-cx-link hover:underline">All posts</Link>
      <h1 className="mt-2 text-[24px] font-semibold text-cx-text">{o.title}</h1>
      <p className="mt-0.5 text-[13px] text-cx-muted">
        {[o.department, o.location, employmentLabel(o.type), o.closes_on ? `apply by ${fmtDate(o.closes_on)}` : null].filter(Boolean).join(" · ")}
      </p>
      {o.description && <div className="mt-5 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{o.description}</div>}
      {o.requirements && (
        <>
          <h2 className="mt-5 text-[15px] font-semibold text-cx-text">What we look for</h2>
          <div className="mt-1 whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{o.requirements}</div>
        </>
      )}
      <h2 className="mb-3 mt-8 text-[18px] font-semibold text-cx-text">Apply for this post</h2>
      <ApplyForm sub={sub} opening={o.id} consent={page.consent} form={(form as PublicForm | null) ?? null} src={src} />
    </CareersFrame>
  );
}
