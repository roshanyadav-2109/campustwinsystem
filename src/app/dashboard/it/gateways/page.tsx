import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext } from "@/lib/it";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { GatewayTest } from "@/components/it/gateway-test";

type Gw = { id: number; provider: string; label: string | null; mode: string; active: boolean; keys_saved: boolean; key_id: string | null };

// Payment gateways, technical view (0979): which gateways exist, which is on, whether keys are saved, and a connection
// test. Keys stay with the finance person (they decide where the money goes); payments and amounts are not shown here.
export default async function ItGatewaysPage() {
  const denied = await guardTab("/dashboard/it/gateways");
  if (denied) return denied;
  if (!(await getItContext())) return null;
  const { data } = await (await createClient()).rpc("it_gateways" as never);
  const d = (data ?? {}) as { rows?: Gw[]; error?: string };
  if (d.error) return <p className="text-[14px] text-down">{d.error}</p>;
  const rows = d.rows ?? [];
  if (!rows.length) return <Card><EmptyState title="No payment gateway yet" hint="The finance person adds the gateway and its keys in Settings, Online payment." /></Card>;
  return (
    <Card>
      <ul className="divide-y divide-hair">
        {rows.map((g) => (
          <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-ink-900">{g.label || g.provider}{g.active ? ", on for payments" : ""}</p>
              <p className="text-[12.5px] text-ink-500">{g.provider}, {g.mode === "test" ? "test mode" : "live"}, {g.keys_saved ? "keys saved" : "no keys yet"}{g.key_id ? `, key ${g.key_id}` : ""}</p>
            </div>
            {g.keys_saved && <GatewayTest id={g.id} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}
