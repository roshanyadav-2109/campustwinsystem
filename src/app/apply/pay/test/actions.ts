"use server";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkTestOrder } from "@/core/payments/gateways";

// "Pay" / "Cancel" on the test gateway for an application fee. The signed link proves it came from our own checkout.
export async function finishApplicationTestPayment(form: FormData) {
  const publicId = String(form.get("order") ?? ""), sig = String(form.get("s") ?? ""), outcome = String(form.get("outcome") ?? "");
  if (!/^[a-f0-9]{24}$/.test(publicId) || !checkTestOrder(publicId, sig)) redirect("/apply");
  const admin = createAdminClient();
  const { data } = await admin.schema("fees" as never).from("payment_order" as never).select("amount, status, provider, mode, enquiry_id").eq("public_id", publicId).maybeSingle();
  // The order lives in the fees schema and the enquiry in public: read the enquiry separately (no cross-schema embed).
  const row = data as unknown as { amount: number; status: string; provider: string; mode: string; enquiry_id: number | null } | null;
  const enq = row?.enquiry_id ? (await admin.from("admission_enquiry" as never).select("public_token").eq("id", row.enquiry_id).maybeSingle()).data as unknown as { public_token: string } | null : null;
  const o = row ? { ...row, enquiry: enq } : null;
  if (!o || o.provider !== "test" || o.mode !== "test" || !o.enquiry) redirect("/apply");
  if (o.status === "created") {
    if (outcome === "pay") await admin.rpc("complete_payment_order" as never, { p_public_id: publicId, p_provider_payment_id: `test_${publicId}`, p_amount: o.amount, p_method: "test" } as never);
    else await admin.rpc("fail_payment_order" as never, { p_public_id: publicId, p_reason: "Cancelled on the test gateway" } as never);
  }
  redirect(`/apply/status/${o.enquiry.public_token}`);
}
