// The order as Finance gives it to a gateway connector (fin.fee_pay_order_for_gateway, through adm.pay_order). Ported shape (1060).
export type GatewayOrder = {
  id: number; school_id: number | null; public_id: string; amount: number; currency: string; status: string;
  provider: string; mode: "live" | "test"; provider_order_id: string | null;
  config: Record<string, unknown>; secret: string | null;
  payer_name: string | null; payer_email: string | null; payer_phone: string | null;
  student_name: string; school_name: string; school_slug: string | null; expires_at: string;
};
