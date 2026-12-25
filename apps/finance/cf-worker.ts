// Worker entry: the edge rate limits (src/core/edge-limits.ts) are checked before the generated OpenNext worker runs.
// Everything else is the generated worker, unchanged.
import { limited, type LimitEnv } from "../../src/core/edge-limits.ts";
// @ts-expect-error: created by the OpenNext build
import worker from "./.open-next/worker.js";

// @ts-expect-error: created by the OpenNext build
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

const entry = {
  async fetch(req: Request, env: LimitEnv, ctx: ExecutionContext): Promise<Response> {
    return (await limited(req, env)) ?? worker.fetch(req, env, ctx);
  },
  // The nightly gateway sweep (wrangler.jsonc "triggers"): payments of the last days that no gateway notice brought (1077).
  async scheduled(_: unknown, env: LimitEnv & { SUPABASE_SERVICE_ROLE_KEY?: string }, ctx: ExecutionContext): Promise<void> {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) return;
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("eternity-finance:gateway-sweep"));
    const hex = Array.from(new Uint8Array(sig), (x) => x.toString(16).padStart(2, "0")).join("");
    const r = await worker.fetch(new Request("https://finance.campustwin.org/api/gateways/sweep", { method: "POST", headers: { "x-sweep-key": hex } }), env, ctx);
    if (!r.ok) console.log("gateway sweep", r.status);
  },
};
export default entry;
