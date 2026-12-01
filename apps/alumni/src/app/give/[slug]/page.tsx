import Link from "next/link";
import { notFound } from "next/navigation";
import { GiveFrame } from "@/components/give-frame";
import { GiveForm } from "@/components/give-form";
import { btnGhost } from "@/components/ui";
import { fmtDate, inr, inrShort, FUND_LABEL } from "@/lib/format";
import { payService, rpc } from "@/lib/payments/service";
import { paymentStatus } from "@/lib/payments";
import { donatePublic } from "./actions";

export const dynamic = "force-dynamic";

type Public = {
  org_id: string; campaign_id: number; org_name: string; entity_name: string; title: string; story: string | null; goal: number | null; deadline: string | null;
  matching_note: string | null; fund_type: string; active: boolean; suggested: number[]; min_amount: number; raised: number; donors: number; anonymous_count: number;
  tax_80g: boolean; foreign_ok: boolean; show_wall: boolean; gateway: { on: boolean };
  teams: { id: number; label: string; goal: number | null; raised: number }[]; wall: { name: string; tier: string | null }[];
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { data } = await rpc<Public>(payService(), "public_campaign", { p_slug: (await params).slug });
  return { title: data?.title ?? "Giving", robots: { index: false } };
}

// The public campaign page: story, progress, recognition wall, teams, and the donation form. No sign-in needed.
export default async function GivePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ pay?: string; ref?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(slug.toLowerCase())) notFound();
  const { data: c } = await rpc<Public>(payService(), "public_campaign", { p_slug: slug });
  if (!c) notFound();
  const pct = c.goal ? Math.min(100, Math.round((Number(c.raised) / Number(c.goal)) * 100)) : null;
  const status = sp.ref ? await paymentStatus(sp.ref) : null;
  const result = sp.pay === "paid" && status?.status === "paid" ? "paid" : sp.pay === "failed" ? "failed" : sp.pay ? "pending" : null;

  return (
    <GiveFrame org={c.org_name} wide>
      {result === "paid" && sp.ref && (
        <div className="mb-4 rounded-[10px] border border-cx-line bg-cx-card p-5" role="status">
          <p className="text-[16px] font-semibold text-cx-text">Thank you. Your gift was received.</p>
          <p className="mt-1 text-[14px] leading-6 text-cx-text-2">Your receipt is ready to open and print.</p>
          <Link href={`/give/receipt/${sp.ref}`} className={`${btnGhost} mt-3`}>Open my receipt</Link>
        </div>
      )}
      {result === "pending" && <p className="mb-4 rounded-[10px] border border-cx-line bg-cx-card p-4 text-[14px] text-cx-text-2" role="status">Your payment is being confirmed by the bank. This can take a few minutes. If it succeeded you will see your receipt when you open this page again.</p>}
      {result === "failed" && <p className="mb-4 rounded-[10px] border border-cx-line bg-cx-card p-4 text-[14px] text-cx-bad" role="alert">The payment did not go through and nothing was taken. You can try again below.</p>}

      <h1 className="text-[26px] font-semibold leading-9 text-cx-text">{c.title}</h1>
      <p className="mt-1 text-[13.5px] text-cx-muted">{c.entity_name} · {FUND_LABEL[c.fund_type]} fund{c.tax_80g ? " · 80G receipt available" : ""}{c.deadline ? ` · until ${fmtDate(c.deadline)}` : ""}</p>
      {c.story && <p className="mt-4 whitespace-pre-line text-[15px] leading-7 text-cx-text-2">{c.story}</p>}

      <div className="mt-5 rounded-[10px] border border-cx-line bg-cx-card p-5">
        <p className="text-[24px] font-semibold tabular-nums text-cx-text">{inr(c.raised)} <span className="text-[14px] font-normal text-cx-muted">{c.goal ? `raised of ${inrShort(c.goal)}` : "raised"}</span></p>
        {pct !== null && <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cx-raised" role="img" aria-label={`${pct}% of the goal`}><div className="h-full rounded-full bg-cx-text" style={{ width: `${pct}%` }} /></div>}
        <p className="mt-2 text-[13px] text-cx-muted">{c.donors} {c.donors === 1 ? "donor" : "donors"}{c.anonymous_count ? `, ${c.anonymous_count} anonymous` : ""}</p>
        {c.matching_note && <p className="mt-2 text-[13.5px] text-cx-text-2">{c.matching_note}</p>}
      </div>

      <div className="mt-5 rounded-[10px] border border-cx-line bg-cx-card p-5">
        <h2 className="mb-3 text-[16px] font-semibold text-cx-text">Give</h2>
        {!c.active ? <p className="text-[14px] text-cx-text-2">This campaign is closed. Thank you to everyone who gave.</p>
          : !c.gateway?.on ? <p className="text-[14px] text-cx-text-2">Online giving is not switched on yet. Please contact the alumni office to give by cheque or bank transfer.</p>
          : <GiveForm action={donatePublic} guest c={{ id: c.campaign_id, slug, suggested: c.suggested, min: Number(c.min_amount), tax80g: c.tax_80g, foreignOk: c.foreign_ok, teams: c.teams }} />}
      </div>

      {c.teams.length > 0 && (
        <div className="mt-5 rounded-[10px] border border-cx-line bg-cx-card p-5">
          <h2 className="mb-2 text-[16px] font-semibold text-cx-text">Teams</h2>
          <ul className="divide-y divide-cx-line">
            {[...c.teams].sort((a, b) => Number(b.raised) - Number(a.raised)).map((t) => (
              <li key={t.id} className="flex items-baseline justify-between gap-3 py-2 text-[14px]"><span className="text-cx-text">{t.label}</span><span className="tabular-nums text-cx-text-2">{inr(t.raised)}{t.goal ? ` of ${inrShort(t.goal)}` : ""}</span></li>
            ))}
          </ul>
        </div>
      )}
      {c.show_wall && c.wall.length > 0 && (
        <div className="mt-5 rounded-[10px] border border-cx-line bg-cx-card p-5">
          <h2 className="mb-2 text-[16px] font-semibold text-cx-text">Our donors</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-cx-text-2">{c.wall.map((w, i) => <li key={i}>{w.name}{w.tier ? <span className="text-cx-muted"> · {w.tier}</span> : null}</li>)}</ul>
        </div>
      )}
    </GiveFrame>
  );
}
