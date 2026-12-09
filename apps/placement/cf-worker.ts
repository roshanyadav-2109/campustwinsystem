// Worker entry: the edge rate limits (src/core/edge-limits.ts) and the institution's own address (src/lib/custom-hosts.ts) are checked
// before the generated OpenNext worker runs.
// Everything else is the generated worker, unchanged.
import { limited, type LimitEnv } from "../../src/core/edge-limits.ts";
import { customHostGate, notSetUp, PUBLIC_SUPABASE } from "./src/lib/custom-hosts.ts";
// @ts-expect-error: created by the OpenNext build
import worker from "./.open-next/worker.js";

// @ts-expect-error: created by the OpenNext build
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

const entry = {
  async fetch(req: Request, env: LimitEnv, ctx: ExecutionContext): Promise<Response> {
    // then an organisation's own Placement address (migration 0901, handed over by CampusTwin's Worker): which organisation it is
    const stop = await limited(req, env);
    if (stop) return stop;
    const gate = await customHostGate(req, "placement", PUBLIC_SUPABASE.url, PUBLIC_SUPABASE.anon);
    if (gate) return typeof gate === "string" ? notSetUp() : gate;
    return worker.fetch(req, env, ctx);
  },
};
export default entry;
