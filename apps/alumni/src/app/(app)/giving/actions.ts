"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { donationFromForm } from "@/lib/donate";
import { startPayment } from "@/lib/payments";
import { emailOk, giveError, intOrNull, isDay, panOk, parseAmount, slugify, str } from "@/lib/giving";
import type { ActionResult } from "@/components/action-form";

// Every action runs with the signed-in person's session; the database functions decide (finance, office, the alumnus's own record).
// These checks only give clearer messages. Actions never call redirect(); they return { go }.
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const fail = (m: string | undefined | null): ActionResult => ({ error: giveError(m) });

// ------------------------------------------------------------ alumni: give, pledge, join
export async function donateSignedIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const campaign = intOrNull(str(f, "campaign_id"));
  if (!campaign) return { error: "Choose a campaign." };
  const { data: c } = await ctx.db.from("campaign").select("id, min_amount, active").eq("org_id", ctx.org.id).eq("id", campaign).maybeSingle();
  const row = c as unknown as { min_amount: number; active: boolean } | null;
  if (!row?.active) return { error: "This campaign is not open for giving." };
  return donationFromForm(f, { db: ctx.db, orgId: ctx.org.id, campaignId: campaign, min: Number(row.min_amount), returnPath: "/giving" });
}

export async function makePledge(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const total = parseAmount(str(f, "total"));
  const first = str(f, "first_due");
  if (!total) return { error: "Enter the pledge amount in rupees." };
  if (!isDay(first)) return { error: "Choose the first due date." };
  const { error } = await loose(db).rpc("create_pledge", {
    p_org: org.id, p_member: intOrNull(str(f, "member_id")), p_campaign: intOrNull(str(f, "campaign_id")), p_name: str(f, "name") || null, p_email: str(f, "email") || null,
    p_total: total, p_instalments: intOrNull(str(f, "instalments")) ?? 1, p_frequency: str(f, "frequency") || "once", p_first_due: first, p_note: str(f, "note") || null,
  });
  return error ? fail(error.message) : done("Pledge saved. You will see a reminder when an instalment is due.");
}

export async function cancelPledge(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("cancel_pledge", { p_org: org.id, p_id: intOrNull(str(f, "id")) });
  return error ? fail(error.message) : done("Pledge cancelled.");
}

export async function joinAssociation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const plan = intOrNull(str(f, "plan_id"));
  if (!plan) return { error: "Choose a plan." };
  const { data: ms, error } = await loose(ctx.db).rpc("start_membership", { p_org: ctx.org.id, p_plan: plan });
  if (error) return fail(error.message);
  const me = await ctx.db.from("member").select("full_name, email").eq("org_id", ctx.org.id).eq("id", ctx.memberId ?? -1).maybeSingle();
  const m = me.data as unknown as { full_name: string; email: string | null } | null;
  const res = await startPayment({ db: ctx.db, orgId: ctx.org.id, purpose: "membership", refId: Number(ms), amount: 0, returnPath: "/giving/membership", payer: { name: m?.full_name ?? "Alumnus", email: m?.email ?? ctx.email ?? undefined } });
  return res.ok ? { go: res.redirectUrl } : fail(res.error);
}

// ------------------------------------------------------------ office: campaigns, teams, tiers
export async function saveCampaignFull(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = intOrNull(str(f, "id"));
  const title = str(f, "title");
  if (!title) return { error: "Add a title." };
  const goal = str(f, "goal") ? parseAmount(str(f, "goal")) : null;
  if (str(f, "goal") && !goal) return { error: "The goal is an amount in rupees." };
  const min = parseAmount(str(f, "min_amount") || "100");
  if (!min || min < 1) return { error: "The smallest gift must be at least ₹1." };
  const suggested = str(f, "suggested").split(/[,\s]+/).filter(Boolean).map((x) => parseAmount(x));
  if (suggested.some((x) => !x) || suggested.length > 6) return { error: "Suggested amounts: up to six amounts in rupees, separated by commas." };
  const slug = (str(f, "slug") || slugify(title)).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(slug)) return { error: "The page address uses letters, numbers and dashes (3 to 60 characters)." };
  const fund = str(f, "fund_type") || "specific";
  if (!["corpus", "specific", "general"].includes(fund)) return { error: "Choose the kind of fund." };
  const row = {
    title, description: str(f, "description") || null, story: str(f, "story") || null, goal, fund_type: fund, eligible_80g: f.get("eligible_80g") === "on",
    slug, is_public: f.get("is_public") === "on", show_wall: f.get("show_wall") === "on", deadline: isDay(str(f, "deadline")) ? str(f, "deadline") : null,
    matching_note: str(f, "matching_note") || null, min_amount: min, suggested_amounts: suggested as number[], issuing_entity_id: intOrNull(str(f, "issuing_entity_id")),
  };
  const t = loose(db).from("campaign");
  const { error } = id ? await t.update(row).eq("org_id", org.id).eq("id", id) : await t.insert({ org_id: org.id, ...row });
  return error ? fail(error.message) : done(id ? "Campaign saved." : "Campaign added.", id ? undefined : "/office/campaigns");
}

export async function toggleCampaignActive(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("campaign").update({ active: str(f, "active") === "1" }).eq("org_id", org.id).eq("id", intOrNull(str(f, "id")) ?? -1);
  return error ? fail(error.message) : done("Saved.");
}

export async function saveTeam(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const label = str(f, "label");
  if (!label) return { error: "Name the team." };
  const goal = str(f, "goal") ? parseAmount(str(f, "goal")) : null;
  const year = intOrNull(str(f, "batch_year"));
  const { error } = await loose(db).from("fund_team").insert({ org_id: org.id, campaign_id: intOrNull(str(f, "campaign_id")), label, kind: year ? "batch" : "custom", batch_year: year, goal });
  return error ? fail(error.message) : done("Team added.");
}

export async function deleteRow(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const table = str(f, "table");
  if (!["fund_team", "donor_tier"].includes(table)) return { error: "Not allowed." };
  const { error } = await loose(db).from(table).delete().eq("org_id", org.id).eq("id", intOrNull(str(f, "id")) ?? -1);
  return error ? fail(error.message) : done("Removed.");
}

export async function saveTier(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const name = str(f, "name"), min = parseAmount(str(f, "min_total"));
  if (!name || !min) return { error: "Give the tier a name and the total at which it starts." };
  const { error } = await loose(db).from("donor_tier").insert({ org_id: org.id, campaign_id: intOrNull(str(f, "campaign_id")), name, min_total: min });
  return error ? fail(error.message) : done("Tier added.");
}

// ------------------------------------------------------------ office: donations
export async function recordDonationAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const amount = parseAmount(str(f, "amount"));
  const pan = str(f, "donor_pan").toUpperCase(), email = str(f, "donor_email").toLowerCase();
  if (!intOrNull(str(f, "campaign_id"))) return { error: "Choose the campaign." };
  if (!str(f, "donor_name")) return { error: "Add the donor's name." };
  if (!amount) return { error: "Enter the amount in rupees and paise." };
  if (!isDay(str(f, "donated_on"))) return { error: "Choose the date." };
  if (pan && !panOk(pan)) return { error: "A PAN has 10 characters, like ABCDE1234F." };
  if (email && !emailOk(email)) return { error: "The email does not look right." };
  const { data, error } = await loose(db).rpc("record_donation", {
    p_org: org.id, p_campaign: intOrNull(str(f, "campaign_id")), p_member: intOrNull(str(f, "member_id")), p_name: str(f, "donor_name"), p_email: email || null, p_pan: pan || null,
    p_address: str(f, "donor_address") || null, p_citizenship: str(f, "donor_citizenship") || "indian", p_amount: amount, p_mode: str(f, "mode"), p_reference: str(f, "reference") || null,
    p_donated_on: str(f, "donated_on"), p_anonymous: f.get("anonymous") === "on", p_instalment: intOrNull(str(f, "instalment_id")), p_team: intOrNull(str(f, "team_id")),
  });
  if (error) return fail(error.message);
  const d = (Array.isArray(data) ? data[0] : data) as { id: number; receipt_number: string | null; not_eligible_why: string | null };
  return done(d.receipt_number ? `Recorded. 80G receipt ${d.receipt_number} issued.` : `Recorded without an 80G receipt: ${d.not_eligible_why}.`, `/giving/receipt/${d.id}`);
}

export async function cancelDonationAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("cancel_donation", { p_org: org.id, p_id: intOrNull(str(f, "id")), p_reason: str(f, "reason") });
  return error ? fail(error.message) : done("Donation cancelled. Its receipt number stays on record as void.");
}

export async function resolvePayment(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("resolve_payment", { p_org: org.id, p_public_id: str(f, "ref"), p_note: str(f, "note") });
  return error ? fail(error.message) : done("Marked as resolved.");
}

// ------------------------------------------------------------ office: gateway and issuing entities
export async function saveGateway(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const provider = str(f, "provider");
  const field = { razorpay: "key_id", payu: "key", cashfree: "app_id", paypal: "client_id" }[provider];
  const config = field ? { [field]: str(f, "merchant_id") } : {};
  const { error } = await loose(db).rpc("save_gateway", { p_org: org.id, p_provider: provider, p_mode: str(f, "mode") || "test", p_config: config });
  return error ? fail(error.message) : done("Payment settings saved.");
}

export async function saveGatewaySecret(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const secret = str(f, "key_secret"), hook = str(f, "webhook_secret");
  if (!secret) return { error: "Enter the key secret." };
  const { error } = await loose(db).rpc("set_gateway_secret", { p_org: org.id, p_secret: JSON.stringify({ key_secret: secret, ...(hook ? { webhook_secret: hook } : {}) }) });
  return error ? fail(error.message) : done("Keys saved. They are stored in a vault and are not shown again.");
}

export async function saveEntity(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const pan = str(f, "pan").toUpperCase();
  if (!str(f, "name")) return { error: "Add the name that signs receipts." };
  if (pan && !panOk(pan)) return { error: "A PAN has 10 characters, like ABCDE1234F." };
  const valid = (k: string) => (isDay(str(f, k)) ? str(f, k) : null);
  const { error } = await loose(db).rpc("save_entity", {
    p_org: org.id, p_id: intOrNull(str(f, "id")), p_name: str(f, "name"), p_kind: str(f, "kind") || "institution", p_address: str(f, "address") || null, p_pan: pan || null,
    p_reg_80g: str(f, "reg_80g") || null, p_reg_valid: valid("reg_80g_valid_until"), p_fcra: f.get("fcra") === "on", p_fcra_number: str(f, "fcra_number") || null,
    p_fcra_valid: valid("fcra_valid_until"), p_prefix: str(f, "receipt_prefix") || null, p_default: f.get("is_default") === "on",
  });
  return error ? fail(error.message) : done("Saved. Receipts use these details only after the owner confirms them.");
}

export async function confirmEntity(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("confirm_entity", { p_org: org.id, p_id: intOrNull(str(f, "id")) });
  return error ? fail(error.message) : done("Confirmed. 80G receipts can now be issued with these details.");
}

// ------------------------------------------------------------ office: membership
export async function savePlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const amount = parseAmount(str(f, "amount"));
  if (!str(f, "name") || !amount) return { error: "Give the plan a name and an amount in rupees." };
  if (!["annual", "lifetime"].includes(str(f, "kind"))) return { error: "Choose annual or lifetime." };
  const { error } = await loose(db).from("member_plan").insert({ org_id: org.id, name: str(f, "name"), kind: str(f, "kind"), amount, description: str(f, "description") || null });
  return error ? fail(error.message) : done("Plan added.");
}

export async function togglePlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("member_plan").update({ active: str(f, "active") === "1" }).eq("org_id", org.id).eq("id", intOrNull(str(f, "id")) ?? -1);
  return error ? fail(error.message) : done("Saved.");
}

export async function recordDues(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  if (!isDay(str(f, "paid_on"))) return { error: "Choose the date." };
  const { data, error } = await loose(db).rpc("record_membership", {
    p_org: org.id, p_member: intOrNull(str(f, "member_id")), p_plan: intOrNull(str(f, "plan_id")), p_mode: str(f, "mode"), p_reference: str(f, "reference") || null, p_paid_on: str(f, "paid_on"),
  });
  if (error) return fail(error.message);
  const d = (Array.isArray(data) ? data[0] : data) as { id: number; receipt_number: string };
  return done(`Recorded. Receipt ${d.receipt_number} issued.`, `/giving/membership/${d.id}`);
}

export async function cancelDues(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("cancel_membership", { p_org: org.id, p_id: intOrNull(str(f, "id")), p_reason: str(f, "reason") });
  return error ? fail(error.message) : done("Membership cancelled.");
}
