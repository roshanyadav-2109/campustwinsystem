import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";

export default async function Recruitment() {
  const ctx = await getCtx();
  redirect(ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec") ? "/recruitment/pipeline" : "/recruitment/requisitions");
}
