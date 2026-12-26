"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, idOf, money, done, rpc, READ_ONLY } from "@/lib/f";
import type { ActionResult } from "@/components/action-form";

// Package F: budgets. A budget is a draft until the finance head approves it; an approved budget is changed by making a new version.

export async function createBudget(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite, readOnly } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const fy = str(f, "fy"), name = str(f, "name");
  if (!/^\d{4}-\d{2}$/.test(fy)) return { error: "Financial year looks like 2026-27." };
  if (!name) return { error: "Give the budget a name." };
  const l = loose(db);
  const { data: last } = await l.from("budget").select("version").eq("org_id", org.id).eq("fy", fy).order("version", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await l.from("budget").insert({ org_id: org.id, fy, name, version: ((last as { version: number } | null)?.version ?? 0) + 1 }).select("id").single();
  if (error) return { error: friendly(error.message) };
  return done("Budget created.", `/budgets/${data.id}`);
}

export async function setBudgetLine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const budget = idOf(str(f, "budget_id")), account = idOf(str(f, "account_id"));
  const annual = money(str(f, "annual"));
  if (!budget || !account) return { error: "Choose the account." };
  if (!(annual >= 0)) return { error: "Enter the yearly amount." };
  let weights: number[] | null = null;
  const w = str(f, "weights");
  if (w) {
    weights = w.split(/[\s,;]+/).filter(Boolean).map(Number);
    if (weights.length !== 12 || weights.some((x) => !Number.isFinite(x) || x < 0) || weights.every((x) => x === 0)) return { error: "Give 12 monthly shares, April first, or leave it blank to spread evenly." };
  }
  return rpc("budget_set_annual", { p_budget: budget, p_account: account, p_cc: idOf(str(f, "cost_centre_id")), p_fund: idOf(str(f, "fund_id")), p_annual: annual, p_weights: weights },
    "Budget line saved.", `/budgets/${budget}`);
}

export async function removeBudgetLine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, canWrite, readOnly } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const budget = idOf(str(f, "budget_id")), account = idOf(str(f, "account_id"));
  if (!budget || !account) return { error: "Unknown line." };
  let q = loose(db).from("budget_line").delete().eq("org_id", org.id).eq("budget_id", budget).eq("account_id", account);
  const cc = idOf(str(f, "cost_centre_id")), fund = idOf(str(f, "fund_id"));
  q = cc ? q.eq("cost_centre_id", cc) : q.is("cost_centre_id", null);
  q = fund ? q.eq("fund_id", fund) : q.is("fund_id", null);
  const { error } = await q;
  if (error) return { error: friendly(error.message) };
  return done("Line removed.", `/budgets/${budget}`);
}

export async function approveBudget(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Unknown budget." };
  return rpc("budget_approve", { p_budget: id }, "Budget approved. It is now the budget in force for its year.", `/budgets/${id}`);
}

export async function copyBudget(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Unknown budget." };
  return rpc("budget_copy", { p_budget: id }, "New version made.", "/budgets");
}

export async function setBudgetStop(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), mode = str(f, "mode");
  if (!id || !["off", "block", "approval"].includes(mode)) return { error: "Choose what happens when an expense would pass the budget." };
  return rpc("budget_set_stop", { p_budget: id, p_mode: mode }, "Saved.", `/budgets/${id}`);
}
