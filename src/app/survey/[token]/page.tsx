import { createAdminClient } from "@/lib/supabase/admin";
import { PublicSurveyForm } from "@/components/accreditation/public-survey-form";

// Public alumni / employer survey (0491), opened from a link or QR the institution shares. No sign-in and
// nothing is created for the visitor; name and organisation are optional.
export const dynamic = "force-dynamic";
export const metadata = { title: "Survey", robots: { index: false, follow: false } };

type Open = { ok: boolean; reason?: "unknown" | "used" | "closed"; kind?: "alumni" | "employer"; title?: string; scale_max?: number; institution?: string;
  programme?: string | null; items?: { id: number; prompt: string }[] };

export default async function PublicSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let s: Open = { ok: false, reason: "unknown" };
  if (/^[a-f0-9]{48,64}$/.test(token)) {
    const { data } = await createAdminClient().rpc("obe_public_survey" as never, { p_token: token } as never);
    if (data) s = data as unknown as Open;
  }
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <p className="text-[12px] font-medium text-ink-500">{s.institution ?? "CampusTwin"} · survey</p>
      {!s.ok ? <>
        <h1 className="mt-2 text-[22px] font-semibold text-ink-900">
          {s.reason === "used" ? "This link has already been used" : s.reason === "closed" ? "This survey is closed" : "This survey link is not valid"}</h1>
        <p className="mt-2 text-[14px] text-ink-700">{s.reason === "used" ? "Each personal link takes one set of answers. Thank you if that was you." : "Please check the link with the institution that sent it."}</p>
      </> : <>
        <h1 className="mt-2 text-[22px] font-semibold text-ink-900">{s.title}</h1>
        <p className="mt-1 text-[14px] text-ink-700">{s.kind === "employer" ? "For employers of our graduates" : "For our alumni"}{s.programme ? ` · ${s.programme}` : ""}. It takes about two minutes.</p>
        <div className="mt-6 text-[13.5px]"><PublicSurveyForm token={token} kind={s.kind!} items={s.items ?? []} scaleMax={s.scale_max ?? 5} /></div>
      </>}
    </main>
  );
}
