"use server";
import { createClient } from "@/lib/supabase";
import { payService, rpc } from "@/lib/payments/service";
import { donationFromForm } from "@/lib/donate";
import { str } from "@/lib/giving";
import type { ActionResult } from "@/components/action-form";

type Page = { org_id: string; campaign_id: number; min_amount: number; active: boolean };

// Public giving: anyone may give; a signed-in alumnus of this institution gives as themselves, everyone else as a guest.
export async function donatePublic(_: ActionResult, f: FormData): Promise<ActionResult> {
  const slug = str(f, "slug").toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(slug)) return { error: "This campaign page is not available." };
  const { data: page } = await rpc<Page>(payService(), "public_campaign", { p_slug: slug });
  if (!page || !page.active) return { error: "This campaign is not open for giving." };
  let db: unknown;
  try {
    const c = await createClient();
    const { data: claims } = await c.auth.getClaims();
    if (claims?.claims?.sub) {
      const { data: role } = await rpc<string | null>(c, "role", { p_org: page.org_id });
      if (role) db = c;
    }
  } catch { /* guest */ }
  return donationFromForm(f, { db, guest: !db, orgId: page.org_id, campaignId: Number(page.campaign_id), min: Number(page.min_amount), returnPath: `/give/${slug}` });
}
