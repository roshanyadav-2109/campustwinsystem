/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { requireArea, headsArea, unitsOf, type OpsCtx, type OpsUnit } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";

// Library pages (package D). The branch comes from ?u=; a person who works in one branch only gets that one. Every list
// comes from a 0318 function or table that checks the branch in the database; these values only shape the screens.
export type LibScope = {
  ctx: OpsCtx; ldb: Loose; branches: OpsUnit[]; branch: OpsUnit | null;
  /** May lend, take back, scan at the chosen branch. */
  canAct: boolean;
  /** Runs the chosen branch (rules, waivers, marking lost). */
  isBranchHead: boolean;
  /** Library head: every branch, moves books, campus rules. */
  isHead: boolean;
  qs: string;
};

export async function libScope(sp: { u?: string }): Promise<LibScope> {
  const ctx = await requireArea("library");
  const branches = unitsOf(ctx, "library");
  const branch = branches.find((b) => String(b.id) === sp.u) ?? branches[0] ?? null;
  const isHead = headsArea(ctx, "library") && !ctx.readOnly;
  return {
    ctx, ldb: loose(ctx.db), branches, branch,
    canAct: !!branch && !ctx.readOnly && branch.myRole !== "viewer",
    isBranchHead: !!branch && !ctx.readOnly && branch.myRole === "head",
    isHead, qs: branch ? `?u=${branch.id}` : "",
  };
}

export const LIB_TABS = [
  { href: "/library", label: "Overview" }, { href: "/library/desk", label: "Issue and return" }, { href: "/library/loans", label: "Loans and fines" },
  { href: "/library/catalogue", label: "Catalogue" }, { href: "/library/holds", label: "Reservations" }, { href: "/library/door", label: "Entry and exit" },
  { href: "/library/rfid", label: "Tags and barcodes" }, { href: "/library/stock-check", label: "Stock check" },
  { href: "/library/reports", label: "Reports" }, { href: "/library/cards", label: "Member cards" },
  { href: "/library/eresources", label: "E-resources" }, { href: "/library/usage", label: "Online use" }, { href: "/library/public", label: "Public catalogue" },
];

export type Loan = {
  id: number; book_id: number; title: string; accession_no: string; copy_no: number | null; member_kind: "student" | "staff"; member_id: number;
  member_name: string; member_detail: string; issued_on: string; due_on: string; returned_on: string | null; days_late: number;
  fine_amount: number; fine_paid: boolean; fine_waived: boolean; renewals: number; branch_id: number; branch: string;
};
export async function loans(ldb: Loose, branch: number | null, view: string, member?: { kind: string; id: number }): Promise<Loan[]> {
  const { data } = await ldb.rpc("ops_lib_loans", { p_branch: branch, p_view: view, p_member_kind: member?.kind ?? null, p_member_id: member?.id ?? null });
  return ((data ?? []) as any[]).map((r) => ({ ...r, id: Number(r.id), fine_amount: Number(r.fine_amount), days_late: Number(r.days_late) }));
}

export const COPY_STATUS: Record<string, string> = { available: "On the shelf", issued: "Out", lost: "Lost", repair: "In repair", withdrawn: "Withdrawn" };
