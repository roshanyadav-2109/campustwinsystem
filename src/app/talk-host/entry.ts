import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { talkHostLabel } from "@/lib/talk-host";

export type TalkEntry = {
  exists: boolean; name?: string; color?: string | null; description?: string; university?: boolean; host?: string;
  signed_in?: boolean; member?: boolean; reason?: string; school?: string; school_name?: string; person?: string;
};

/** The TALK at this address, and which of its institutions the signed-in person takes part from (0246). */
export const getTalkEntry = cache(async (): Promise<{ label: string; entry: TalkEntry } | null> => {
  const label = await talkHostLabel((await headers()).get("host"));
  if (!label) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("talk_host_entry" as never, { p_label: label } as never);
  const entry = (data ?? { exists: false }) as TalkEntry;
  return entry.exists ? { label, entry } : null;
});
