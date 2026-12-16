// Worker entry: the edge rate limits (src/core/edge-limits.ts: sign-in pages, and public forms such as the enquiry form and the
// applicant portal's one-time code) are checked before the generated OpenNext worker runs. Everything else is the generated worker.
import { limited, type LimitEnv } from "../../src/core/edge-limits.ts";
// @ts-expect-error: created by the OpenNext build
import worker from "./.open-next/worker.js";

// @ts-expect-error: created by the OpenNext build
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

const entry = {
  async fetch(req: Request, env: LimitEnv, ctx: ExecutionContext): Promise<Response> {
    const stop = await limited(req, env);
    if (stop) return stop;
    return worker.fetch(req, env, ctx);
  },
};
export default entry;
