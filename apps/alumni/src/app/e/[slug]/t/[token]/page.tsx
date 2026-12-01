import Link from "next/link";
import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { fmtWhen, inr } from "@/lib/format";
import { qrSvg } from "@/lib/qr";
import { REG_LABEL } from "@/lib/events";
import { EventFrame } from "@/components/event-frame";
import { ActionForm, Submit } from "@/components/action-form";
import { Status, btnPrimary, btnDanger, inputCls, labelCls } from "@/components/ui";
import { payGuest, cancelGuest } from "../../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your ticket" };

type T = { status: string; name: string; seats: number; ticket: string | null; amount_due: number; paid: boolean; checked_in: boolean; qr_token: string; slug: string; title: string; starts_at: string; ends_at: string | null; venue: string | null; online_url: string | null };

// A guest's ticket. The secret token in the address is the only key; it shows the QR code for the entrance and nothing else about anyone.
export default async function GuestTicket({ params, searchParams }: { params: Promise<{ slug: string; token: string }>; searchParams: Promise<{ pay?: string }> }) {
  const { slug, token } = await params;
  if (!/^[0-9a-f]{32}$/.test(token)) notFound();
  const { data } = await serviceClient("alum").rpc("event_ticket_public", { p_token: token });
  const t = data as T | null;
  if (!t || t.slug !== slug) notFound();
  const pay = (await searchParams).pay;
  return (
    <EventFrame>
      <div className="rounded-[10px] border border-cx-line bg-cx-card p-6">
        <h1 className="text-[22px] font-semibold text-cx-text">{t.title}</h1>
        <p className="mt-1 text-[14px] text-cx-text-2">{fmtWhen(t.starts_at)}{t.venue ? `, ${t.venue}` : ""}</p>
        <p className="mt-3 text-[14.5px] text-cx-text">{t.name} · {t.seats} seat{t.seats > 1 ? "s" : ""}{t.ticket ? ` · ${t.ticket}` : ""}</p>
        <p className="mt-1"><Status tone={t.status === "confirmed" ? "ok" : t.status === "cancelled" ? "off" : "warn"}>{REG_LABEL[t.status] ?? t.status}</Status></p>
        {pay === "paid" && t.status !== "confirmed" && <p className="mt-3 text-[13.5px] text-cx-text-2">Thank you. Your payment is being confirmed. Refresh this page in a moment.</p>}
        {pay === "failed" && <p className="mt-3 text-[13.5px] text-cx-bad">The payment did not go through. You can try again.</p>}
        {t.status === "confirmed" && (
          <div className="mt-4">
            <div className="inline-block rounded-md border border-cx-line bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg(t.qr_token, 200).svg }} />
            <p className="mt-1 text-[12.5px] text-cx-muted">Show this code at the entrance. Keep this page link private.{t.checked_in ? " You have been checked in." : ""}</p>
            {t.online_url && <p className="mt-3 text-[14px]"><a href={t.online_url} target="_blank" rel="noreferrer" className="font-medium text-cx-link hover:underline">Join online</a></p>}
            <p className="mt-3 text-[13px]"><a href={`/api/ics/${t.slug}`} className="text-cx-link hover:underline">Add to calendar</a></p>
          </div>
        )}
        {t.status === "pending_payment" && (
          <ActionForm action={payGuest} className="mt-4 space-y-3">
            <input type="hidden" name="token" value={token} />
            <div><label className={labelCls} htmlFor="email">Your email (for the payment receipt)</label><input id="email" name="email" type="email" required className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Opening payment">Pay {inr(t.amount_due)}</Submit>
          </ActionForm>
        )}
        {t.status === "waitlisted" && <p className="mt-3 text-[13.5px] text-cx-text-2">You are on the waiting list. Bookmark this page and check back: if a seat frees up it will show here.</p>}
        {(t.status === "confirmed" || t.status === "waitlisted" || t.status === "pending_payment") && !t.checked_in && (
          <ActionForm action={cancelGuest} className="mt-5"><input type="hidden" name="token" value={token} /><input type="hidden" name="slug" value={slug} /><Submit className={btnDanger} pending="Cancelling">Cancel registration</Submit></ActionForm>
        )}
        <p className="mt-5 text-[13px]"><Link href={`/e/${slug}`} className="text-cx-link hover:underline">Back to the event</Link></p>
      </div>
    </EventFrame>
  );
}
