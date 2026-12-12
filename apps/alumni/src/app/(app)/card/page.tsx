import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { qrSvg } from "@/lib/qr";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { PrintButton } from "@/components/print-button";
import { issueCard } from "./actions";

export const metadata = { title: "My ID card" };

// A printable alumni ID card. The QR opens /v/<token>, a public page that shows only name, batch and whether the card is valid.
export default async function Card() {
  const { db, org, memberId } = await requireSetUp();
  if (!memberId) redirect("/profile/status");
  const l = loose(db);
  const [{ data: m }, { data: card }, { data: s }] = await Promise.all([
    l.from("member").select("full_name, batch_year, programme, photo_key").eq("id", memberId).single(),
    l.from("id_card").select("serial, token, valid_until, status").eq("member_id", memberId).eq("status", "active").maybeSingle(),
    l.from("settings").select("display_name, brand_name").eq("org_id", org.id).maybeSingle(),
  ]);
  const inst = s?.brand_name ?? s?.display_name ?? org.name;
  const live = card && card.valid_until >= new Date().toISOString().slice(0, 10);
  const origin = `https://alumni${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}`;
  return (
    <div>
      <PageHeader title="My ID card" sub="Show it at events and campus visits"><span className="print:hidden">{live && <PrintButton />}</span></PageHeader>
      {live ? (
        <div className="mx-auto w-full max-w-[420px] rounded-[14px] border border-cx-line-strong bg-cx-card p-6 print:border-black">
          <p className="text-[12px] uppercase text-cx-muted">{inst}</p>
          <p className="text-[13px] font-medium text-cx-text-2">Alumni</p>
          <div className="mt-4 flex items-center gap-4">
            {m?.photo_key
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={`/api/files?kind=photo&member=${memberId}`} alt="" width={84} height={84} className="h-[84px] w-[84px] rounded-md border border-cx-line object-cover" />
              : <span className="flex h-[84px] w-[84px] items-center justify-center rounded-md border border-cx-line bg-cx-raised text-[28px] font-semibold text-cx-muted">{m?.full_name?.slice(0, 1)}</span>}
            <div><p className="text-[18px] font-semibold text-cx-text">{m?.full_name}</p><p className="text-[13.5px] text-cx-text-2">Batch of {m?.batch_year ?? ""}</p>{m?.programme && <p className="text-[13px] text-cx-muted">{m.programme}</p>}</div>
          </div>
          <div className="mt-5 flex items-end justify-between gap-4">
            <div className="text-[12.5px] text-cx-muted"><p className="font-mono text-cx-text">{card.serial}</p><p>Valid until {fmtDate(card.valid_until)}</p></div>
            <div dangerouslySetInnerHTML={{ __html: qrSvg(`${origin}/v/${card.token}`, 110).svg }} />
          </div>
        </div>
      ) : (
        <Section>
          <p className="text-[14px] text-cx-text-2">You do not have a current card. It carries your photo, batch and a QR code anyone can scan to confirm you are a verified alumnus of {inst}.</p>
          <ActionForm action={issueCard} className="mt-3"><Submit className={btnPrimary} pending="Making your card">Get my card</Submit></ActionForm>
        </Section>
      )}
    </div>
  );
}
