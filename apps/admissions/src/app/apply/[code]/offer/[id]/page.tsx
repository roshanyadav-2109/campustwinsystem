import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { CODE_RE, portalRpc, portalToken, type PortalMe } from "@/lib/portal";
import { OfferLetter } from "@/components/letter";
import type { PortalOffers } from "@/lib/offers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offer letter", robots: { index: false } };

// The applicant's printable offer letter. Only for the signed-in applicant, and only for their own applications.
export default async function PortalLetter({ params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  if (!CODE_RE.test(code) || !/^\d{1,18}$/.test(id)) notFound();
  const token = await portalToken();
  if (!token) redirect(`/apply/${code}`);
  const { data: me } = await portalRpc<PortalMe>("portal_me", { p_code: code, p_token: token });
  if (!me) redirect(`/apply/${code}`);
  for (const a of me.applications) {
    const { data } = await portalRpc<PortalOffers>("portal_offers", { p_code: code, p_token: token, p_app: a.id });
    const o = data?.offers.find((x) => x.id === Number(id));
    if (!data || !o || !data.letter) continue;
    if (!["offered", "accepted", "admitted"].includes(o.status)) notFound();
    const host = (await headers()).get("host");
    const l = data.letter;
    return (
      <OfferLetter back={{ href: `/apply/${code}/form/${a.form_id}`, label: "Back to your application" }} d={{
        institution: l.name ?? "Admissions", address: l.address, offerNo: o.offer_no, date: o.created_at.slice(0, 10), applicant: l.applicant ?? "Applicant", appNo: l.app_no ?? "",
        dob: l.dob, programme: o.programme, campus: o.campus, quota: o.quota, seatCategory: o.seat_category, expiresOn: o.expires_on, admitBy: o.admit_by, fee: o.accept_fee,
        scholarship: o.scholarship, concession: o.concession, note: o.letter_note, terms: l.terms, signatory: l.signatory, portalUrl: host ? `https://${host}/apply/${code}` : null,
      }} />
    );
  }
  notFound();
}
