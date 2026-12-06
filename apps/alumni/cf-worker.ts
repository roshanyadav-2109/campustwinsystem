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
};
export default entry;
