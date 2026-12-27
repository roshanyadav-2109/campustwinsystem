import "server-only";

// Ported from CampusTwin (src/core/payments/hosted.ts, 1060): gateways where the payer goes to the gateway's own page (PayU, Easebuzz,
// CCAvenue, Cashfree, HDFC). Each says which keys it needs, how to send the payer, and how to ask the gateway what happened. Nothing that
// comes back through the browser is trusted: the result is read from the gateway's own status API with the institution's keys.
import type { GatewayOrder } from "@/lib/payments/gateways";

export type KeyField = { name: string; label: string; secret: boolean; hint?: string; pattern?: string };
export type Step =
  | { kind: "post"; action: string; fields: Record<string, string> }
  | { kind: "redirect"; url: string }
  | { kind: "cashfree"; sessionId: string; mode: "sandbox" | "production" };
export type Verified =
  | { status: "paid"; paymentId: string; amount: number; method?: string; fee?: number; paidAt?: string; providerOrderId?: string }
  | { status: "failed"; reason: string }
  | { status: "pending" }
  | { status: "unknown" };
export type Keys = { config: Record<string, string>; secret: Record<string, string> };

export interface HostedGateway {
  id: string;
  label: string;
  fields: KeyField[];
  /** The order keeps one reference at the gateway: a second one made by a double click is dropped. */
  oneRef?: boolean;
  start(order: GatewayOrder, keys: Keys, ctx: { callbackUrl: string; origin: string }): Promise<{ ok: true; step: Step; providerOrderId?: string } | { ok: false; error: string }>;
  verify(order: GatewayOrder, keys: Keys): Promise<Verified>;
  verifyPosted?(order: GatewayOrder, keys: Keys, posted: URLSearchParams): Verified;
  noticeOrderId?(raw: string, contentType: string): string | null;
  test?(keys: Keys, mode: "live" | "test"): Promise<{ ok: true; note?: string } | { ok: false; error: string }>;
}

export function keysOf(o: Pick<GatewayOrder, "config" | "secret">, fields: KeyField[]): Keys | null {
  let secret: Record<string, string> = {};
  try { secret = o.secret ? JSON.parse(o.secret) : {}; } catch { return null; }
  const config = Object.fromEntries(Object.entries(o.config ?? {}).map(([k, v]) => [k, String(v ?? "")]));
  for (const f of fields) if (!(f.secret ? secret[f.name] : config[f.name])) return null;
  return { config, secret };
}

export async function postForm(url: string, body: Record<string, string>): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; EternityAdmissions/1.0)" }, body: new URLSearchParams(body).toString() });
    return { ok: r.ok, status: r.status, text: await r.text() };
  } catch { return { ok: false, status: 0, text: "" }; }
}
