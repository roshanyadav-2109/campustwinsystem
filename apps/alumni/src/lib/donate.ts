import "server-only";
import type { ActionResult } from "@/components/action-form";
import { startPayment } from "@/lib/payments";
import { emailOk, giveError, intOrNull, panOk, parseAmount, str } from "@/lib/giving";

// Turns the donation form into a payment (package D). Used by the public campaign page and by the signed-in Giving page.
// Whatever the browser sends is only a request: the database checks the campaign, the amount range, PAN, FCRA, team and instalment.
export async function donationFromForm(f: FormData, o: { db?: unknown; guest?: boolean; orgId: string; campaignId: number; min: number; returnPath: string }): Promise<ActionResult> {
  const preset = parseAmount(str(f, "preset"));
  const amount = parseAmount(str(f, "amount")) ?? preset;
  const name = str(f, "name"), email = str(f, "email").toLowerCase(), pan = str(f, "donor_pan").toUpperCase();
  if (!amount) return { error: "Choose or type an amount in rupees." };
  if (amount < o.min) return { error: `The smallest gift for this campaign is ₹${o.min}.` };
  if (!name) return { error: "Enter your name." };
  if (email && !emailOk(email)) return { error: "The email does not look right." };
  if (o.guest && !email) return { error: "Enter your email address." };
  if (pan && !panOk(pan)) return { error: "A PAN has 10 characters, like ABCDE1234F." };
  const cit = str(f, "donor_citizenship") || "indian";
  const res = await startPayment({
    db: o.db, guest: o.guest, orgId: o.orgId, purpose: "donation", refId: o.campaignId, amount, returnPath: o.returnPath,
    payer: { name, email: email || undefined, phone: str(f, "phone") || undefined, meta: {
      donor_citizenship: cit, donor_pan: pan || null, donor_address: str(f, "donor_address") || null,
      anonymous: f.get("anonymous") === "on", consent_recognition: f.get("consent_recognition") === "on",
      team_id: intOrNull(str(f, "team_id")), instalment_id: intOrNull(str(f, "instalment_id")),
    } },
  });
  return res.ok ? { go: res.redirectUrl } : { error: giveError(res.error) };
}
