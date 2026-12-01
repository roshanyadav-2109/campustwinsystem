// Payment contract (frozen, package D). Alumni never holds money: every payment
// is made with the institution's OWN gateway keys. The amount always comes from
// the database row; a connector never credits anything itself, it only reports
// what the gateway proved and alum.complete_payment records it (idempotent).

export type PayPurpose = "donation" | "ticket" | "membership";

/** Who is paying. `meta` carries purpose-specific details (donation: donor_pan, donor_address, donor_citizenship, anonymous). */
export type Payer = { name: string; email?: string; phone?: string; meta?: Record<string, unknown> };

export type GatewayOrder = {
  id: number; org_id: string; public_id: string; purpose: PayPurpose; amount: number; currency: string; status: string;
  provider: string; mode: "live" | "sandbox" | "test"; provider_order_id: string | null;
  config: Record<string, unknown>; secret: string | null;
  payer_name: string | null; payer_email: string | null; payer_phone: string | null;
  org_name: string; webhook_public_id: string; expires_at: string;
};

export type Checkout = { ok: true; redirectUrl: string; providerOrderId?: string } | { ok: false; error: string };

export type WebhookOutcome =
  | { kind: "paid"; publicId: string; paymentId: string; amount: number; providerOrderId?: string; paidAt?: string; method?: string; fee?: number }
  | { kind: "failed"; publicId: string; reason: string }
  | { kind: "refund"; publicId: string; amount: number; ref: string; chargeback?: boolean }
  | { kind: "ignored" };

export interface GatewayConnector {
  id: string;
  label: string;
  /** Start a payment: where to send the payer. */
  checkout(order: GatewayOrder, ctx: { origin: string; returnPath: string }): Promise<Checkout>;
  /** The payer comes back to our return route (GET query or POST form). Prove the payment with the gateway; never trust the browser. */
  verifyReturn?(order: GatewayOrder, params: URLSearchParams): Promise<WebhookOutcome>;
  /** A server-to-server notice; must verify its signature with this institution's webhook secret. */
  webhook?(request: Request, lookup: (publicId: string) => Promise<GatewayOrder | null>): Promise<WebhookOutcome>;
  /** For gateways with no webhook: read the order's current state from the gateway (refunds made there). Run periodically. */
  readback?(order: GatewayOrder): Promise<WebhookOutcome[]>;
}

export type StartResult = { ok: true; publicId: string; redirectUrl: string } | { ok: false; error: string };

export type PaymentStatus = {
  public_id: string; org_id: string; purpose: PayPurpose; ref_id: number | null; amount: number;
  status: "created" | "paid" | "failed" | "refunded" | "expired"; paid_at: string | null; needs_review: boolean;
};
