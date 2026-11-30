import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { fmtDate } from "@/lib/format";
import { CareersFrame, loadBrand } from "../../public-frame";
import { AnswerForm } from "./answer-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your offer", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

type View = {
  ok: boolean; decided?: string | null; org_name?: string; number?: string; subject?: string; body?: string; joining_on?: string;
  valid_till?: string | null; expires_at?: string; candidate?: string;
};

// The candidate's own page for an offer. The long private address is the only credential. A wrong,
// used-up or expired link all show the same message.
export default async function OfferPage({ params }: { params: Promise<{ sub: string; token: string }> }) {
  const { sub: raw, token } = await params;
  const sub = raw.toLowerCase();
  const brand = await loadBrand(sub);
  if (!brand) notFound();
  const { data } = /^[0-9a-f]{48}$/.test(token) ? await serviceClient("hr").rpc("public_offer_view", { p_sub: sub, p_token: token }) : { data: null };
  const v = (data ?? { ok: false }) as View;

  return (
    <CareersFrame page={brand} sub={sub}>
      {!v.ok ? (
        <div className="rounded-[10px] border border-cx-line bg-cx-card p-6">
          <p className="text-[16px] font-semibold text-cx-text">This link is not valid any more.</p>
          <p className="mt-1 text-[13.5px] text-cx-muted">It may have expired or already been used. Please contact {brand.name} if you need a new one.</p>
        </div>
      ) : v.decided ? (
        <div className="rounded-[10px] border border-cx-line bg-cx-card p-6" role="status">
          <p className="text-[16px] font-semibold text-cx-text">You have {v.decided === "accepted" ? "accepted" : "declined"} offer {v.number}.</p>
          <p className="mt-1 text-[13.5px] text-cx-muted">Thank you. There is nothing more to do on this page.</p>
        </div>
      ) : (
        <>
          <h1 className="text-[22px] font-semibold text-cx-text">{v.subject || `Offer ${v.number}`}</h1>
          <p className="mt-0.5 text-[13px] text-cx-muted">
            Offer {v.number}{v.joining_on ? ` · joining ${fmtDate(v.joining_on)}` : ""}{v.valid_till ? ` · please answer by ${fmtDate(v.valid_till)}` : ""}
          </p>
          <article className="mt-5 whitespace-pre-line rounded-[10px] border border-cx-line bg-cx-card p-6 text-[14px] leading-6 text-cx-text">{v.body}</article>
          <h2 className="mb-3 mt-8 text-[18px] font-semibold text-cx-text">Your answer</h2>
          <AnswerForm sub={sub} token={token} candidate={v.candidate ?? ""} />
        </>
      )}
    </CareersFrame>
  );
}
