import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { cleanSrc, type PublicForm } from "@/lib/apply-form";
import { loadCareers } from "../../frame";
import { ApplyForm } from "../../[id]/apply-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Apply", robots: { index: false, follow: false } };

// The application form on its own, for putting inside the organisation's own website (an iframe). No header or links around it.
export default async function Embed({ params, searchParams }: { params: Promise<{ sub: string; id: string }>; searchParams: Promise<{ src?: string }> }) {
  const { sub: raw, id } = await params;
  const sub = raw.toLowerCase();
  if (!/^\d+$/.test(id)) notFound();
  const page = await loadCareers(sub, Number(id));
  const o = page?.openings[0];
  if (!page || !o) notFound();
  const src = cleanSrc((await searchParams).src) ?? "embed";
  const { data: form } = await serviceClient("hr").rpc("public_form", { p_sub: sub, p_opening: o.id });
  return (
    <main className="min-h-dvh bg-cx-bg p-3">
      <h1 className="mb-3 text-[18px] font-semibold text-cx-text">Apply: {o.title}</h1>
      <ApplyForm sub={sub} opening={o.id} consent={page.consent} form={(form as PublicForm | null) ?? null} src={src} />
    </main>
  );
}
