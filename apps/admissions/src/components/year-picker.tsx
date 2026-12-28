import { getCtx } from "@/lib/context";
import { sessionsOf } from "@/lib/session";
import { YearSelect } from "@/components/year-select";

/** The admission session, at the right end of the title row (owner, 28 Dec 2026: never small text under the title). */
export async function YearPicker() {
  const ctx = await getCtx();
  return <YearSelect list={await sessionsOf(ctx)} head={ctx.isHead} />;
}
