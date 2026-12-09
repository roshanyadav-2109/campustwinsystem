// Worker entry. The generated OpenNext worker loads the Next.js server inside the first request a fresh
// Worker copy receives; on the free plan (10 ms of CPU per request) that load alone uses up the limit.
// Importing the server here loads it while the Worker starts up, which has its own, larger allowance,
// so requests only pay for their own work. Everything else is the generated worker, unchanged (after the edge rate limits).
// @ts-expect-error: created by the OpenNext build
import "./.open-next/server-functions/default/handler.mjs";

// Next.js also prepares itself once (manifests, routes) on the first request. Doing that here, at start-up,
// means a request cut off for CPU can never leave it half done for every later request on this copy.
// scripts/patch-worker.mjs exposes the server object after the build.
const nextServer = (globalThis as unknown as { __ctNextServer?: { prepare(): Promise<void> } }).__ctNextServer;
if (nextServer) {
  try { await nextServer.prepare(); } catch (e) { console.error("Next.js prepare at start-up failed; it will run on the first request", e); }
}

// @ts-expect-error: created by the OpenNext build
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
// @ts-expect-error: created by the OpenNext build
import worker from "./.open-next/worker.js";
import { limited, type LimitEnv } from "./src/core/edge-limits.ts";
import { customHostGate, notSetUp, withSlugCookie } from "./src/core/custom-hosts.ts";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./src/lib/supabase/config.ts";

type Env = LimitEnv & { PLACEMENT?: { fetch(req: Request): Promise<Response> } };

// An institution's own address first (src/core/custom-hosts.ts, migration 0901): every custom host on the zone reaches this
// Worker ("*/*" route); a Placement address goes on to the Placement Worker (which counts its own rate limits), an unknown one
// gets "not set up", and "send visitors of our address to yours" redirects. Then the edge rate limits
// (src/core/edge-limits.ts), then the generated worker.
const entry = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const gate = await customHostGate(req, "campustwin", SUPABASE_URL, SUPABASE_ANON_KEY);
    if (gate === "placement") return env.PLACEMENT ? env.PLACEMENT.fetch(req) : notSetUp();
    if (gate) return gate;
    const stop = await limited(req, env);
    if (stop) return stop;
    return withSlugCookie(req, await worker.fetch(req, env, ctx));
  },
};
export default entry;
