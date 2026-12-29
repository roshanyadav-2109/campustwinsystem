/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";

// A change to a LIVE payment gateway by the IT coordinator (0991) tells the account owner and the Finance Heads here, until they mark it seen.
// The database answers only for them (fin.gateway_alerts); for anyone else this shows nothing.
export async function GatewayAlertBanner({ db, orgId }: { db: any; orgId: string | null }) {
  if (!orgId) return null;
  const { data, error } = await db.rpc("gateway_alerts", { p_org: orgId });
  const d = (error ? null : data) as { count?: number; items?: { id: number; who: string | null; summary: string }[] } | null;
  if (!d?.count) return null;
  const first = d.items?.[0];
  return (
    <div role="alert" className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">
      <span className="font-medium">The IT coordinator changed a live payment gateway.</span>{" "}
      {first ? `${first.summary}${first.who ? `, by ${first.who}` : ""}. ` : ""}
      {d.count > 1 ? `${d.count - 1} more. ` : ""}
      <Link href="/gateway-changes" className="font-medium underline">See Online payment changes</Link>
    </div>
  );
}
