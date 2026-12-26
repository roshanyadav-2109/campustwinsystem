import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { None } from "@/components/student/record-list";
import { Research } from "@/components/research/research";
import type { Count, Item, Setup } from "@/components/research/types";
import { PageHead } from "@/ui/parts";

// Research records (1117), colleges and universities: teachers keep their own, the HoD or the research cell confirms them, and the
// confirmed ones are counted for NAAC criterion 3 and NIRF.
export default async function ResearchPage() {
  const denied = await guardTab("/dashboard/research");
  if (denied) return denied;
  const supabase = await createClient();
  const { data } = await supabase.rpc("research_setup" as never);
  const setup = data as unknown as Setup | null;
  if (!setup) return <><PageHead title="Research" /><None art="no-access">Research records are for the staff of colleges and universities.</None></>;
  const wide = setup.all || setup.heads.length > 0;
  const none = Promise.resolve({ data: [] as unknown });
  const [mine, others, calendar, academic] = await Promise.all([
    supabase.rpc("research_list" as never, { p_mine: true } as never),
    wide ? supabase.rpc("research_list" as never, { p_mine: false } as never) : none,
    wide ? supabase.rpc("research_counts" as never, { p_academic: false } as never) : none,
    wide ? supabase.rpc("research_counts" as never, { p_academic: true } as never) : none,
  ]);
  return <Research setup={setup} mine={(mine.data ?? []) as unknown as Item[]} others={wide ? ((others.data ?? []) as unknown as Item[]) : null}
    calendar={(calendar.data ?? []) as unknown as Count[]} academic={(academic.data ?? []) as unknown as Count[]} />;
}
