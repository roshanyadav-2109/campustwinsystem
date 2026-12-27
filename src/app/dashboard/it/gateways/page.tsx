import { headers } from "next/headers";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext } from "@/lib/it";
import type { GatewayRow } from "@/components/settings/payment-gateways";
import { Line } from "@/components/student/records";
import { ItGateways } from "@/components/it/gateways";
import { ItHead, ItTabs } from "@/components/it/head";

type Gw = { id: number; provider: string; label: string | null; mode: "live" | "test"; active: boolean; keys_saved: boolean; config: Record<string, string> | null; updated_at: string };

// Payment gateways for the IT coordinator (0979, keys added in 0991): add a gateway, save its keys, test the connection.
// Switching online payment on or off, the gateway application and the payee details stay with the finance person.
// Every action here is written to the gateway change log that the finance head reads (Finance, Gateway changes), and a change to a live gateway tells them.
export default async function ItGatewaysPage() {
  const denied = await guardTab("/dashboard/it/gateways");
  if (denied) return denied;
  const ctx = await getItContext();
  if (!ctx) return null;
  const db = await createClient();
  const [{ data }, { data: awaiting }] = await Promise.all([db.rpc("it_gateways" as never), db.rpc("gateways_awaiting_trial" as never)]);
  const waiting = (awaiting ?? []) as unknown as string[];
  const d = (data ?? {}) as { rows?: Gw[]; error?: string };
  if (d.error) return <div><ItHead at="/gateways" /><Line bad>{d.error}</Line></div>;
  const gateways: GatewayRow[] = (d.rows ?? []).map((g) => ({
    id: g.id, provider: g.provider, label: g.label, mode: g.mode, active: g.active, hasKeys: g.keys_saved,
    merchantId: g.config?.merchant_id ?? "", keyId: g.config?.key_id ?? "", config: g.config ?? {}, updated_at: g.updated_at, awaiting: waiting.includes(g.provider),
  }));
  const host = (await headers()).get("host") ?? "";
  return <ItGateways gateways={gateways} webhookBase={`https://${host}`} payer={ctx.session.school.higherEd ? "students" : "parents"} tabs={<ItTabs at="/gateways" />} />;
}
