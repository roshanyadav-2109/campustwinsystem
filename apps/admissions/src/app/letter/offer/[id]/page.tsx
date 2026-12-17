import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";
import { todayIST } from "@/lib/format";
import { OfferLetter } from "@/components/letter";
import type { OfferFull } from "@/lib/offers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offer letter", robots: { index: false } };

// The printable offer letter for the office. Outside the app shell on purpose: no sidebar, no bars.
export default async function LetterPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("offer").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const o = data as OfferFull | null;
  if (!o || o.status === "waiting_approval") notFound();
  const [{ data: a }, { data: p }, { data: s }] = await Promise.all([
    db.from("application").select("app_no, full_name, dob").eq("id", o.application_id).maybeSingle(),
    db.from("programme").select("name, campus").eq("id", o.programme_id).maybeSingle(),
    db.from("settings").select("display_name, brand_name, address, letter_signatory, letter_terms").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  if (!a || !p) notFound();
  await logAccess(ctx, "print", `offer:${o.id}`, o.offer_no);
  const host = (await headers()).get("host");
  return (
    <OfferLetter back={{ href: `/offers/${o.id}`, label: "Back to the offer" }} d={{
      institution: s?.brand_name || s?.display_name || ctx.org.name, address: s?.address ?? null, offerNo: o.offer_no, date: o.created_at.slice(0, 10) || todayIST(),
      applicant: a.full_name ?? "Applicant", appNo: a.app_no, dob: a.dob, programme: p.name, campus: p.campus, quota: o.quota, seatCategory: o.seat_category,
      expiresOn: o.expires_on, admitBy: o.admit_by, fee: o.accept_fee, scholarship: o.scholarship, concession: o.concession, note: o.letter_note,
      terms: s?.letter_terms ?? null, signatory: s?.letter_signatory ?? null, portalUrl: host && ctx.publicCode ? `https://${host}/apply/${ctx.publicCode}` : null,
    }} />
  );
}
