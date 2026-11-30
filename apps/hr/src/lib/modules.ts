import "server-only";
import { loose } from "@/lib/loose";
import type { Ctx } from "@/lib/context";

// Plan modules. Recruitment and appraisal are part of the top plan; a trial has everything. The
// database decides (hr.module_on) and also refuses to create new posts, requisitions or cycles
// without it; this only lets a page say so politely instead of showing an error later.
export type Module = "recruitment" | "appraisal";

export async function moduleOn(ctx: Ctx, module: Module): Promise<boolean> {
  const { data } = await loose(ctx.db).rpc("module_on", { p_org: ctx.org.id, p_module: module });
  return data !== false;
}
