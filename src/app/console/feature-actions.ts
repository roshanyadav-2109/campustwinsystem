"use server";
import { revalidatePath } from "next/cache";
import { consoleRpc, gate } from "@/lib/support";
import { refreshBrand } from "@/lib/brand-server";

// One switch of the feature tree (1181). The database checks the person, the institution and the feature again, and writes the log line.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function setFeature(account: string, orgs: string[], product: string, key: string, on: boolean): Promise<{ ok: boolean; message?: string }> {
  if (!UUID.test(account) || !Array.isArray(orgs) || !orgs.length || orgs.length > 200 || !orgs.every((o) => UUID.test(o)) || typeof on !== "boolean") return { ok: false, message: "Could not save. Try again." };
  const u = await gate("features.manage", "institutions", `${on ? "switch on" : "switch off"} ${String(product).slice(0, 30)} ${String(key).slice(0, 60)}`, account);
  if (!u) return { ok: false, message: "You cannot change this." };
  const { error } = await consoleRpc("feature_set", { p_by: u.email, p_account: account, p_orgs: orgs, p_product: product, p_key: key, p_on: on });
  if (error) return { ok: false, message: error.message === "Not allowed" ? "You cannot change this." : "Could not save. Try again." };
  if (product === "campustwin") refreshBrand();
  revalidatePath(`/console/features/${account}`);
  return { ok: true };
}
