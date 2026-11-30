import { serviceClient } from "@/lib/service";
import { CareersFrame, type CareersPage } from "./frame";

// The branded frame for a candidate's own pages (offer, status). Brand only; nothing about the posts.
export async function loadBrand(sub: string): Promise<CareersPage | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(sub)) return null;
  const { data } = await serviceClient("hr").rpc("public_brand", { p_sub: sub });
  const b = data as { name: string; colour: string; has_logo: boolean; logo_version: number } | null;
  if (!b?.name) return null;
  return { org_id: "", name: b.name, colour: b.colour ?? "#1f2937", has_logo: !!b.has_logo, logo_version: b.logo_version ?? 0, sub, intro: null, consent: "", openings: [] };
}

export { CareersFrame };
