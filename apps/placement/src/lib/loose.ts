/* eslint-disable @typescript-eslint/no-explicit-any */
import type { createClient } from "@/lib/supabase";

// Tables and functions added after database.types.ts was last generated (roles, audit trail, approvals, billing, and
// every later package's tables) are read through this loose view of the signed-in client, so packages do not depend on
// each other regenerating database.types.ts. Row security still decides everything; this only relaxes compile-time types.
type Db = Awaited<ReturnType<typeof createClient>>;
export type Loose = {
  rpc(fn: string, args?: Record<string, unknown>): Promise<{ data: any; error: { message: string } | null }>;
  from(table: string): any;
};
export const loose = (db: Db) => db as unknown as Loose;
