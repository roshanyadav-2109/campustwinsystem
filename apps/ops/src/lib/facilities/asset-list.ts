import { todayIST, addDays } from "@/lib/format";
import type { Loose } from "@/lib/loose";
import type { OwnField } from "@/lib/facilities/own-fields";

export const SHOW: [string, string][] = [["all", "In the register"], ["warranty", "Warranty ending (60 days)"], ["amc", "AMC ending or lapsed"], ["repair", "Under repair"], ["insurance", "Insurance ending or ended"], ["gone", "Written off, disposed, lost"]];

/** The register's filters, the same for the page and the download. */
export function assetQuery(db: Loose, columns: string, sp: { show?: string; q?: string; unit?: string }) {
  const show = SHOW.some(([k]) => k === sp.show) ? sp.show! : "all";
  const today = todayIST();
  let q = db.schema("ops").from("asset").select(columns);
  if (show === "gone") q = q.in("status", ["written_off", "disposed", "lost"]); else q = q.not("status", "in", "(written_off,disposed,lost)");
  if (show === "warranty") q = q.gte("warranty_to", today).lte("warranty_to", addDays(today, 60));
  if (show === "amc") q = q.not("amc_to", "is", null).lte("amc_to", addDays(today, 60)).gte("amc_to", addDays(today, -365));
  if (show === "repair") q = q.eq("status", "under_repair");
  if (show === "insurance") q = q.not("insured_to", "is", null).lte("insured_to", addDays(today, 60));
  if (Number(sp.unit)) q = q.eq("unit_id", Number(sp.unit));
  const term = (sp.q ?? "").trim().slice(0, 60).replace(/[%,()*]/g, " ");
  if (term) q = q.or(`code.ilike.%${term}%,name.ilike.%${term}%,serial_no.ilike.%${term}%,category.ilike.%${term}%,sub_category.ilike.%${term}%`);
  return { q, show, term };
}

/** The institution's own fields that are in use (the database shows them only to people who work with assets). */
export async function ownFields(db: Loose): Promise<OwnField[]> {
  const { data } = await db.schema("ops").from("asset_field").select("id, category, name, kind, required").is("removed_at", null).order("category").order("id").limit(1000);
  return (data ?? []) as OwnField[];
}

export const ownValue = (f: OwnField, v: string) => (f.kind === "yesno" ? (v === "yes" ? "Yes" : v === "no" ? "No" : "") : v);
