import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** how many terms this institution's year has: 2 unless the office chose trimesters or quarters */
export const termsPerYear = cache(async (): Promise<number> => {
  const { data } = await (await createClient()).rpc("terms_per_year" as never);
  return data === 3 || data === 4 ? data : 2;
});
