/* eslint-disable @typescript-eslint/no-explicit-any */
import type { createClient } from "@/lib/supabase";

// Phase 0 tables and functions (settings, roles, billing, access log, context)
// are read through this loose view of the signed-in client, so this phase does
// not depend on regenerating database.types.ts while other phases edit it.
// Row security still decides everything; this only relaxes compile-time types.
type Db = Awaited<ReturnType<typeof createClient>>;
export type Loose = {
  rpc(fn: string, args?: Record<string, unknown>): Promise<{ data: any; error: { message: string } | null }>;
  from(table: string): any;
  schema(name: string): Loose;
};
export const loose = (db: Db) => db as unknown as Loose;
