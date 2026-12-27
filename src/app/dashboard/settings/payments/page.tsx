import { isFinance } from "@/lib/roles";
import { getOwnerSettings } from "@/lib/data/management";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendTo } from "@/lib/product-redirect";
import { headers } from "next/headers";
import type { PaymentProfile } from "@/components/settings/gateway-application";
import { createClient } from "@/lib/supabase/server";
import type { GatewayRow } from "@/components/settings/payment-gateways";
import { PaymentsPage, type OrderRow } from "@/components/settings/payments";

// Settings → Online payment (office; principal sees the payments list).
export default async function PaymentSettingsPage() {
  const denied = await guardTab("/dashboard/settings/payments");
  if (denied) return denied;
  const session = await getSession();
  // a school whose fees are kept in Eternity Finance takes online payments through Finance's gateways (0867)
  sendTo("finance", session, "gateway", "/fees/gateways");
  const supabase = await createClient();
  // payment settings belong to the finance person (0272): the finance head; with none, the office. Not the head, not the IT coordinator.
  const owner = await getOwnerSettings();
  const [gwRes, ordRes, attRes, waitRes] = await Promise.all([
    supabase.schema("fees" as never).from("payment_gateway" as never).select("id, provider, label, mode, active, config, secret_id, updated_at").order("id"),
    supabase.schema("fees" as never).from("payment_order" as never).select("id, created_at, amount, status, mode, provider, failure_reason, refund_due, refunded_amount, method, student_id, fee_payment:fee_payment_id(receipt_no)")
      .order("created_at", { ascending: false }).limit(100),
    supabase.schema("fees" as never).from("payment_order" as never).select("id, created_at, amount, status, mode, provider, failure_reason, refund_due, refunded_amount, method, student_id, fee_payment:fee_payment_id(receipt_no)")
      .or("status.eq.review,refund_due.gt.0").order("created_at").limit(500),
    supabase.rpc("gateways_awaiting_trial" as never),
  ]);
  const awaiting = (waitRes.data ?? []) as unknown as string[];
  const gateways: GatewayRow[] = ((gwRes.data ?? []) as unknown as (Omit<GatewayRow, "hasKeys" | "merchantId"> & { secret_id: string | null; config: { merchant_id?: string; key_id?: string } })[])
    .map((g) => ({ id: g.id, provider: g.provider, label: g.label, mode: g.mode, active: g.active, hasKeys: !!g.secret_id, merchantId: g.config?.merchant_id ?? "", keyId: g.config?.key_id ?? "", config: g.config as Record<string, string>, updated_at: g.updated_at, awaiting: awaiting.includes(g.provider) }));
  const host = (await headers()).get("host") ?? "";
  const site = `https://${host}`;
  const { data: prof } = isFinance(session) ? await supabase.schema("fees" as never).from("payment_profile" as never).select("legal_name, entity_type, registration_no, gstin, pan_last4, contact_name, contact_phone, contact_email, address, expected_monthly, bank_holder, bank_ifsc, bank_last4, admission_refundable, refund_days, hostel_rule, transport_rule, extra_terms, grievance_name").maybeSingle() : { data: null };
  // Orders live in the fees schema and students in public: student names are read separately (no cross-schema embed).
  type RawOrder = Omit<OrderRow, "student"> & { student_id: number | null };
  const rawOrders = (ordRes.data ?? []) as unknown as RawOrder[], rawAttention = (attRes.data ?? []) as unknown as RawOrder[];
  const sids = [...new Set([...rawOrders, ...rawAttention].map((o) => o.student_id).filter((x): x is number => x != null))];
  const { data: names } = sids.length ? await supabase.from("student").select("id, full_name, photo_path, gender").in("id", sids) : { data: [] };
  const studentOf = new Map(((names ?? []) as { id: number; full_name: string; photo_path: string | null; gender: string | null }[]).map((n) => [n.id, n]));
  const withStudent = (o: RawOrder) => ({ ...o, student: (o.student_id != null ? studentOf.get(o.student_id) : undefined) ?? null }) as unknown as OrderRow;
  const orders = rawOrders.map(withStudent);
  const attention = rawAttention.map(withStudent);
  const note = owner.payments ? null : owner.finance_here ? `Your finance head${owner.finance_names ? `, ${owner.finance_names},` : ""} looks after payment settings. See Who to contact.` : "The office looks after payment settings.";
  return (
    <PaymentsPage gateways={owner.payments ? gateways : []} orders={orders} attention={attention} owner={!!owner.payments} note={note} canResolve={isFinance(session)}
      profile={(prof ?? null) as unknown as PaymentProfile | null} site={site} school={{ name: session?.school.name ?? "", higherEd: !!session?.school.higherEd }} />
  );
}
