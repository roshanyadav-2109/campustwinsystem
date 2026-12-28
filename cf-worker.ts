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
import { customHostGate, knownHost, notSetUp, withSlugCookie } from "./src/core/custom-hosts.ts";
import { withoutWww } from "./src/core/www-hosts.ts";
import { filesEdge, type FilesEnv } from "./src/core/files-gate.ts";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./src/lib/supabase/config.ts";

type Env = LimitEnv & FilesEnv & { PLACEMENT?: { fetch(req: Request): Promise<Response> } };

// An institution's own address first (src/core/custom-hosts.ts, migration 0901): every custom host on the zone reaches this
// Worker ("*/*" route); a Placement address goes on to the Placement Worker (which counts its own rate limits), an unknown one
// gets "not set up", and "send visitors of our address to yours" redirects. Then the edge rate limits
// (src/core/edge-limits.ts), then the generated worker.
// Files (/files/..., src/core/files-gate.ts) are this Worker's on media.campustwin.org and on every custom address, a Placement
// one too: uploads and public files are answered here without Next.js; opening a private file goes on to the app.
const entry = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const plain = withoutWww(req.url); // www.tsnms.campustwin.org -> tsnms.campustwin.org
    if (plain) return new Response(null, { status: 308, headers: { location: plain, "cache-control": "public, max-age=3600" } });
    const gate = await customHostGate(req, "campustwin", SUPABASE_URL, SUPABASE_ANON_KEY);
    const files = new URL(req.url).pathname.startsWith("/files/");
    if (gate === "placement" && !files) return env.PLACEMENT ? env.PLACEMENT.fetch(req) : notSetUp();
    if (gate && typeof gate !== "string") return gate;
    const stop = await limited(req, env);
    if (stop) return stop;
    if (files) {
      const known = knownHost(new URL(req.url).hostname);
      const done = await filesEdge(req, env, ctx, known?.product === "campustwin" ? known.slug : null);
      if (done) return done;
    }
    return withSlugCookie(req, await worker.fetch(req, env, ctx));
  },
};
export default entry;
