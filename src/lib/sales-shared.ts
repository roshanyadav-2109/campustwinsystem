// Display helpers for Sales, safe for client components (src/lib/sales.ts is server-only and re-exports these).
// ---- display helpers
export const STATUS: Record<string, string> = { new: "New", contacted: "Contacted", demo_done: "Demo done", quote_sent: "Quote sent", won: "Won", lost: "Lost" };
export const QSTATUS: Record<string, string> = { draft: "Draft", awaiting_approval: "Awaiting approval", sent: "Sent", viewed: "Viewed", changes_requested: "Changes asked",
  accepted: "Accepted", declined: "Declined", expired: "Expired", lost: "Lost" };
export const TYPE_NAME: Record<string, string> = { school: "School", college: "College", university: "University" };
export const PLAN_NAME: Record<string, string> = { yearly: "Yearly upfront", quarterly: "Quarterly", monthly: "Monthly", batch: "Per batch, whole course upfront" };
export const inr = (n: number | null | undefined) => (n == null ? "-" : "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
export const dmy = (iso: string | null | undefined) => {
  if (!iso) return "-";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00+05:30" : iso);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};
