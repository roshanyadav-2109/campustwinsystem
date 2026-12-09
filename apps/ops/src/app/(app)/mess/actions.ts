"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// Mess actions. Each calls one 0316 function in the person's own session; the database decides who may do what
// (mess staff: their mess; the mess head, office or finance: settings and bills). Checks here only give clearer messages.

const MEAL = new Set(["breakfast", "lunch", "snacks", "dinner"]);
async function call(fn: string, args: Record<string, unknown>, ok: string | ((d: unknown) => string), fail: string): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: dbError(error, fail) };
  revalidatePath("/mess", "layout");
  return { ok: typeof ok === "function" ? ok(data) : ok };
}
const id = (f: FormData, k: string) => intOrNull(str(f, k));
const mealsMask = (f: FormData) => f.getAll("meals").reduce<number>((n, v) => n | (Number(v) & 15), 0);

export async function saveSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rates = ["rate_breakfast", "rate_lunch", "rate_snacks", "rate_dinner"].map((k) => numOrNull(str(f, k)) ?? 0);
  if (rates.some((r) => r < 0 || r > 10000)) return { error: "Meal rates are between 0 and 10,000 rupees." };
  const monthly = numOrNull(str(f, "monthly_rate")) ?? 0;
  if (monthly < 0 || monthly > 1_000_000) return { error: "Give the monthly rate in rupees." };
  const meals = mealsMask(f);
  if (!meals) return { error: "Tick the meals this mess serves." };
  return call("ops_mess_save_settings", {
    p_mess: id(f, "mess"), p_hostel: id(f, "hostel"), p_capacity: id(f, "capacity"), p_billing: str(f, "billing") === "flat" ? "flat" : "per_meal",
    p_rates: rates, p_monthly: monthly, p_rebate_min_days: id(f, "rebate_min_days") ?? 3, p_guest_rate: numOrNull(str(f, "guest_rate")) ?? 0,
    p_skip_cutoff: id(f, "skip_cutoff_hours") ?? 6, p_due_days: id(f, "fee_due_days") ?? 15, p_meals: meals,
  }, "Settings saved.", "Could not save the settings.");
}

export async function saveMenu(_: ActionResult, f: FormData): Promise<ActionResult> {
  const day = str(f, "day"); const meal = str(f, "meal");
  if (!isDay(day) || !MEAL.has(meal)) return { error: "Choose the day and meal." };
  return call("ops_mess_menu_save", { p_mess: id(f, "mess"), p_day: day, p_meal: meal, p_items: str(f, "items"), p_veg: str(f, "veg") !== "no", p_note: str(f, "note") || null },
    str(f, "items") ? "Menu saved." : "Menu entry removed.", "Could not save the menu.");
}
export async function copyWeek(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"); const to = str(f, "to");
  if (!isDay(from) || !isDay(to)) return { error: "Choose the weeks." };
  return call("ops_mess_menu_copy_week", { p_mess: id(f, "mess"), p_from_week: from, p_to_week: to, p_overwrite: str(f, "overwrite") === "on" },
    (n) => `${n} meals copied.`, "Could not copy the week.");
}

export async function enrol(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"); const meals = mealsMask(f) || 15;
  if (!isDay(from)) return { error: "Give the start date." };
  const hostel = id(f, "hostel");
  const students = f.getAll("student").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!hostel && !students.length) return { error: "Choose the students or a hostel." };
  return hostel
    ? call("ops_mess_enrol_hostel", { p_mess: id(f, "mess"), p_hostel: hostel, p_from: from, p_meals: meals }, (n) => `${n} residents put on the plan.`, "Could not enrol.")
    : call("ops_mess_enrol", { p_mess: id(f, "mess"), p_students: students, p_from: from, p_meals: meals }, (n) => (n ? `${n} put on the plan.` : "Already on a plan."), "Could not enrol.");
}
export async function endPlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const to = str(f, "to");
  if (!isDay(to)) return { error: "Give the last day." };
  return call("ops_mess_end_plan", { p_plan: id(f, "plan"), p_to: to }, "Plan ended.", "Could not end the plan.");
}
export async function changePlan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"); const meals = mealsMask(f);
  if (!isDay(from) || !meals) return { error: "Tick the meals and give the date." };
  return call("ops_mess_change_plan", { p_plan: id(f, "plan"), p_meals: meals, p_from: from }, "Meals changed.", "Could not change the meals.");
}
export async function setDiet(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("set_mess_preference", { p_student: id(f, "student"), p_diet: str(f, "diet"), p_avoid: f.getAll("avoid").map(String) }, "Diet saved.", "Could not save the diet.");
}

export async function mark(_: ActionResult, f: FormData): Promise<ActionResult> {
  const day = str(f, "day"); const meal = str(f, "meal");
  if (!isDay(day) || !MEAL.has(meal)) return { error: "Choose the day and meal." };
  const present = f.getAll("present").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return call("ops_mess_mark", { p_mess: id(f, "mess"), p_day: day, p_meal: meal, p_present: present }, `${present.length} marked served.`, "Could not save.");
}
export async function scan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const meal = str(f, "meal");
  if (!MEAL.has(meal) || !str(f, "code")) return { error: "Scan the ID card or type the admission number." };
  const { data, error } = await loose(ctx.db).rpc("ops_mess_scan", { p_mess: id(f, "mess"), p_meal: meal, p_code: str(f, "code") });
  if (error) return { error: dbError(error, "Could not mark the meal.") };
  const r = (data ?? [])[0];
  revalidatePath("/mess", "layout");
  const extra = r ? [r.diet && r.diet !== "veg" ? r.diet.replace("_", "-") : "", (r.avoid ?? []).length ? `no ${(r.avoid as string[]).join(", ").replace(/_/g, " ")}` : "", r.sick ? "sick meal" : ""].filter(Boolean).join("; ") : "";
  if (!r?.ok) return { error: `${r?.student_name ? r.student_name + ": " : ""}${r?.message ?? "Not marked."}` };
  return { ok: `${r.student_name}: ${r.message}${extra ? ` (${extra})` : ""}` };
}
export async function addGuest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const day = str(f, "day"); const meal = str(f, "meal");
  if (!isDay(day) || !MEAL.has(meal)) return { error: "Choose the day and meal." };
  if (str(f, "name").length < 2) return { error: "Give the guest's name." };
  const pay = str(f, "pay");
  return call("ops_mess_guest_add", { p_mess: id(f, "mess"), p_day: day, p_meal: meal, p_name: str(f, "name"), p_guests: id(f, "guests") ?? 1,
    p_bill_student: pay === "student" ? id(f, "student") : null, p_paid_cash: pay === "cash", p_note: str(f, "note") || null }, "Guest written down.", "Could not save the guest.");
}
export async function removeGuest(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_mess_guest_remove", { p_id: id(f, "id") }, "Removed.", "Could not remove.");
}

export async function sickRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"); const to = str(f, "to") || from;
  if (!id(f, "student")) return { error: "Choose the student." };
  if (!isDay(from) || !isDay(to)) return { error: "Give the days." };
  return call("ops_mess_sick_request", { p_student: id(f, "student"), p_from: from, p_to: to, p_meals: mealsMask(f) || 15, p_service: str(f, "service") || "room_delivery" },
    "Sick meals asked.", "Could not save.");
}
export async function sickStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const step = str(f, "step");
  return call("ops_mess_sick_step", { p_id: id(f, "id"), p_step: step }, step === "accept" ? "Accepted." : step === "decline" ? "Declined." : "Saved.", "Could not save.");
}

export async function issueStock(_: ActionResult, f: FormData): Promise<ActionResult> {
  const qty = numOrNull(str(f, "qty"));
  if (!id(f, "item")) return { error: "Choose the item." };
  if (!qty || qty <= 0) return { error: "Give how many." };
  return call("ops_mess_stock_issue", { p_mess: id(f, "mess"), p_item: id(f, "item"), p_qty: qty, p_note: str(f, "note") || null }, "Taken from stock.", "Could not take it from stock.");
}

export async function closeMonth(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("mess_close_month", { p_mess: id(f, "mess"), p_month: str(f, "month") }, (n) => `${n} draft bills made. Check them, then post.`, "Could not close the month.");
}
export async function postBills(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("mess_post_bills", { p_month: str(f, "month"), p_mess: id(f, "mess") }, (n) => `${n} bills posted to Fees; families are told.${Number(n) >= 400 ? " Post again for the rest." : ""}`, "Could not post the bills.");
}
export async function cancelBill(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!str(f, "reason")) return { error: "Say why." };
  return call("mess_bill_cancel", { p_id: id(f, "id"), p_reason: str(f, "reason") }, "Bill cancelled.", "Could not cancel the bill.");
}

// ---------------------------------------------------------------- coupons, closures, caterer, join requests (0908)
const MEALS_LIST = [["breakfast", "Breakfast"], ["lunch", "Lunch"], ["snacks", "Snacks"], ["dinner", "Dinner"]] as const;
const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export async function couponSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const windows: Record<string, [string, string]> = {};
  for (const [k, l] of MEALS_LIST) {
    const a = str(f, `${k}_from`); const b = str(f, `${k}_to`);
    if (!isTime(a) || !isTime(b) || b <= a) return { error: `Give the ${l.toLowerCase()} times (the end after the start).` };
    windows[k] = [a, b];
  }
  const accepts = str(f, "scan_accepts");
  if (!["id_card", "coupon", "either"].includes(accepts)) return { error: "Choose what the counter takes." };
  return call("ops_mess_coupon_settings", { p_mess: id(f, "mess"), p_scan_accepts: accepts, p_windows: windows,
    p_join_requests: str(f, "join_requests") === "on", p_closure_rebate: str(f, "closure_rebate") === "on" }, "Coupon settings saved.", "Could not save the settings.");
}

export async function makeCoupons(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"); const to = str(f, "to") || from;
  if (!isDay(from) || !isDay(to)) return { error: "Choose the days." };
  return call("ops_mess_coupons_generate", { p_mess: id(f, "mess"), p_from: from, p_to: to, p_hostel: id(f, "hostel"), p_per_day: str(f, "per") === "day", p_students: null },
    (n) => (Number(n) ? `${n} coupons made.` : "Everyone already has coupons for those days."), "Could not make the coupons.");
}
export async function cancelCoupon(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (str(f, "reason").length < 3) return { error: "Say why (for example: lost)." };
  return call("ops_mess_coupon_cancel", { p_id: id(f, "id"), p_reason: str(f, "reason"), p_reissue: str(f, "reissue") !== "no" },
    (n) => (n ? "Cancelled; a new coupon is ready to print." : "Cancelled."), "Could not cancel the coupon.");
}
export async function guestCoupon(_: ActionResult, f: FormData): Promise<ActionResult> {
  const day = str(f, "day"); const meal = str(f, "meal"); const pay = str(f, "pay");
  if (!isDay(day) || !MEAL.has(meal)) return { error: "Choose the day and meal." };
  if (str(f, "name").length < 2) return { error: "Give the guest's name." };
  if (!["cash", "mess_bill", "fee", "free"].includes(pay)) return { error: "Choose how the guest pays." };
  if ((pay === "mess_bill" || pay === "fee") && !id(f, "student")) return { error: "Choose the student who pays." };
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc("ops_mess_guest_coupon", { p_mess: id(f, "mess"), p_day: day, p_meal: meal, p_name: str(f, "name"),
    p_guests: id(f, "guests") ?? 1, p_pay: pay, p_student: pay === "mess_bill" || pay === "fee" ? id(f, "student") : null, p_note: str(f, "note") || null });
  if (error) return { error: dbError(error, "Could not issue the guest coupon.") };
  revalidatePath("/mess", "layout");
  return { ok: "Guest coupon issued.", go: `/print/mess-coupons?m=${id(f, "mess")}&coupon=${data}` };
}
export async function shareCoupons(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await loose(ctx.db).rpc("ops_mess_coupon_share", { p_mess: id(f, "mess"), p_student: id(f, "student"), p_days: id(f, "days") ?? 31 });
  if (error) return { error: dbError(error, "Could not make the link.") };
  return { ok: "Link made.", go: `/mess/coupons?m=${id(f, "mess")}&day=${str(f, "day")}&shared=${data}&sid=${id(f, "student")}&who=${encodeURIComponent(str(f, "who"))}` };
}
export async function unshareCoupons(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_mess_coupon_unshare", { p_mess: id(f, "mess"), p_student: id(f, "student") }, "Link stopped.", "Could not stop the link.");
}

export async function addClosure(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = str(f, "from"); const to = str(f, "to") || from;
  if (!isDay(from) || !isDay(to)) return { error: "Choose the days." };
  if (str(f, "reason").length < 3) return { error: "Give the reason students will see." };
  const meals = mealsMask(f);
  if (!meals) return { error: "Tick the meals that are closed." };
  return call("ops_mess_closure_add", { p_mess: id(f, "mess"), p_from: from, p_to: to, p_meals: meals, p_hostel: id(f, "hostel"), p_reason: str(f, "reason") },
    "Mess closed for those meals. Coupons are void and students see the reason.", "Could not save the closure.");
}
export async function removeClosure(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_mess_closure_remove", { p_id: id(f, "id") }, "Closure removed; coupons are back.", "Could not remove the closure.");
}

export async function saveCaterer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rates = ["rate_breakfast", "rate_lunch", "rate_snacks", "rate_dinner"].map((k) => numOrNull(str(f, k)) ?? 0);
  if (rates.some((r) => r < 0 || r > 10000)) return { error: "Rates are between 0 and 10,000 rupees." };
  const from = str(f, "from");
  if (!isDay(from)) return { error: "Give the start date." };
  if (!id(f, "vendor") && str(f, "name").length < 2) return { error: "Choose a vendor or give the caterer's name." };
  return call("ops_mess_caterer_save", { p_mess: id(f, "mess"), p_vendor: id(f, "vendor"), p_name: str(f, "name") || null, p_rates: rates, p_from: from, p_note: str(f, "note") || null },
    "Caterer saved.", "Could not save the caterer.");
}

export async function decideJoin(_: ActionResult, f: FormData): Promise<ActionResult> {
  const approve = str(f, "step") === "approve";
  if (!approve && str(f, "note").length < 3) return { error: "Say why it is declined." };
  return call("ops_mess_join_decide", { p_id: id(f, "id"), p_approve: approve, p_note: str(f, "note") || null },
    approve ? "Approved; the student is on the plan." : "Declined; the student is told.", "Could not save.");
}
