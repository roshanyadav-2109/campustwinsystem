import "server-only";
// Which family of file icons an institution sees. It follows the accounts its people sign in with, set in Settings, Sign-in
// (school.sign_in_methods, read with the same function the sign-in page uses).
//   Google allowed (alone, or together with Microsoft) -> Google's icons. Both are on for a new institution, and Google comes
//   first on the sign-in page, so it is the one most people there use.
//   Microsoft only -> Microsoft's icons.   Neither (email only) -> our own.
import { isolateCache } from "@/lib/isolate-cache";
import { createClient } from "@/lib/supabase/server";
import type { FileFamily } from "./file-icon";

export const familyFor = (methods: readonly string[]): FileFamily =>
  methods.includes("google") ? "google" : methods.includes("microsoft") ? "microsoft" : "plain";

// the same for everyone at an institution and changes rarely: kept 10 minutes per server copy
const read = isolateCache<string, FileFamily>(10 * 60_000, async (slug) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sign_in_options" as never, { p_slug: slug } as never);
  if (error) throw error;
  return familyFor((data as { methods: string[] | null }[] | null)?.[0]?.methods ?? []);
});

/** For the dashboard layout: <FileFamilyProvider family={await fileFamily(session.school.slug)}>. Never fails: our own icons then. */
export async function fileFamily(slug: string | null | undefined): Promise<FileFamily> {
  if (!slug) return "plain";
  try { return await read(slug); } catch { return "plain"; }
}
