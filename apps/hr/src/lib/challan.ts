// Challans (PF, ESI, Professional Tax, Labour Welfare Fund, TDS): shared constants and the storage key for a receipt.
// Receipts live in private storage under hr/<organisation>/challan/<challan>/<random>.<ext>.
export const CHALLAN_KINDS = [["tds", "TDS (income tax on salary)"], ["pf", "Provident Fund (ECR)"], ["esi", "ESI"], ["pt", "Professional Tax"], ["lwf", "Labour Welfare Fund"]] as const;
export const kindLabel = (k: string) => CHALLAN_KINDS.find((x) => x[0] === k)?.[1] ?? k;
export const RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const RECEIPT_MAX = 10 * 1024 * 1024;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export const challanKey = (org: string, id: number, type: string) => `hr/${org}/challan/${id}/${crypto.randomUUID()}.${EXT[type] ?? "bin"}`;
export const challanKeyBelongs = (key: string, org: string, id: number) =>
  /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,399}$/.test(key) && !key.split("/").some((p) => p === "" || p === "." || p === "..") && key.startsWith(`hr/${org}/challan/${id}/`);

export const QUARTERS = [["1", "Q1 April to June (due 31 July)"], ["2", "Q2 July to September (due 31 October)"], ["3", "Q3 October to December (due 31 January)"], ["4", "Q4 January to March (due 31 May)"]] as const;
export const DEDUCTOR_TYPES = [["K", "Company"], ["M", "Branch or division of a company"], ["F", "Firm"], ["P", "Association of persons"], ["T", "Association of persons (trust)"],
  ["J", "Artificial juridical person"], ["B", "Body of individuals"], ["Q", "Individual or HUF"], ["S", "State Government"], ["A", "Central Government"],
  ["D", "Statutory body (Central Government)"], ["E", "Statutory body (State Government)"], ["G", "Autonomous body (Central Government)"], ["H", "Autonomous body (State Government)"],
  ["L", "Local authority (Central Government)"], ["N", "Local authority (State Government)"]] as const;

export function currentFy(): string {
  const d = new Date();
  return `${d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1}-04-01`;
}
export const fyLabel = (fy: string) => `${fy.slice(0, 4)}-${String(Number(fy.slice(0, 4)) + 1).slice(2)}`;
export const rupees = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
