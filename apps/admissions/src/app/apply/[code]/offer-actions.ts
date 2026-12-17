"use server";
import { redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { friendly } from "@/lib/format";

// The applicant answers an offer, pays the seat-acceptance fee, or asks to withdraw or for a refund (1046).
// The session token and the public code decide whose application it is; the database checks again.
async function start(f: FormData) {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), form = Number(f.get("form"));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0 || !Number.isInteger(form) || form <= 0) redirect("/");
  if (!token) redirect(`/apply/${code}`);
  return { code, app, form, token: token as string, back: `/apply/${code}/form/${form}` };
}
const say = (back: string, msg: string) => `${back}?off=${encodeURIComponent(msg)}`;

export async function respondOffer(f: FormData): Promise<void> {
  const { code, token, back } = await start(f);
  const offer = Number(f.get("offer")), accept = f.get("accept") === "1";
  if (!Number.isInteger(offer) || offer <= 0) redirect(say(back, "Offer not found."));
  const { data, error } = await portalRpc<string>("portal_offer_respond", { p_code: code, p_token: token, p_offer: offer, p_accept: accept });
  redirect(say(back, error ? friendly(error) : data === "accepted" ? "You have accepted the offer. The office will contact you about the next steps." : "You have declined the offer."));
}

// "Accept and pay": the payment is the acceptance. Routes to the gateway page like the application fee.
export async function payToAccept(f: FormData): Promise<void> {
  const { code, app, token, back } = await start(f);
  const { data, error } = await portalRpc<{ public_id: string; provider: string }>("portal_pay_start", { p_code: code, p_token: token, p_app: app, p_purpose: "acceptance" });
  if (error || !data) redirect(say(back, friendly(error)));
  if (data.provider === "test") redirect(`/apply/${code}/pay/test/${data.public_id}`);
  if (data.provider === "razorpay") redirect(`/apply/${code}/pay/razorpay/${data.public_id}`);
  redirect(say(back, "Online payment opens here soon. Please pay at the admissions office."));
}

export async function askRequest(f: FormData): Promise<void> {
  const { code, app, token, back } = await start(f);
  const kind = String(f.get("kind") ?? ""), reason = String(f.get("reason") ?? "").trim().slice(0, 1000), pay = Number(f.get("payment"));
  if (!["withdraw", "refund"].includes(kind)) redirect(say(back, "Choose what you are asking for."));
  if (reason.length < 3) redirect(say(back, "Say why."));
  if (kind === "refund" && !(Number.isInteger(pay) && pay > 0)) redirect(say(back, "Choose the payment you want back."));
  const { error } = await portalRpc("portal_request", { p_code: code, p_token: token, p_app: app, p_kind: kind, p_reason: reason, p_payment: kind === "refund" ? pay : null });
  redirect(say(back, error ? friendly(error) : "Your request is with the office. You will see the answer here."));
}
