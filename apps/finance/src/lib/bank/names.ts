// Indian banks for the "add your bank account" form: [name, IFSC prefix, statement and payment file format].
export const INDIAN_BANKS: [string, string, string][] = [
  ["State Bank of India", "SBIN", "sbi"], ["HDFC Bank", "HDFC", "hdfc"], ["ICICI Bank", "ICIC", "icici"], ["Axis Bank", "UTIB", "axis"],
  ["Kotak Mahindra Bank", "KKBK", "kotak"], ["Bank of Baroda", "BARB", "bob"], ["Punjab National Bank", "PUNB", "pnb"], ["Canara Bank", "CNRB", "canara"],
  ["Union Bank of India", "UBIN", "union"], ["IndusInd Bank", "INDB", "generic"], ["Yes Bank", "YESB", "yes"], ["IDFC FIRST Bank", "IDFB", "generic"],
  ["Indian Bank", "IDIB", "indianbank"], ["Bank of India", "BKID", "boi"], ["Central Bank of India", "CBIN", "centralbank"], ["Indian Overseas Bank", "IOBA", "generic"],
  ["UCO Bank", "UCBA", "generic"], ["Bank of Maharashtra", "MAHB", "generic"], ["Punjab & Sind Bank", "PSIB", "generic"], ["IDBI Bank", "IBKL", "generic"],
  ["Federal Bank", "FDRL", "generic"], ["South Indian Bank", "SIBL", "generic"], ["Karnataka Bank", "KARB", "generic"], ["Karur Vysya Bank", "KVBL", "generic"],
  ["City Union Bank", "CIUB", "generic"], ["Tamilnad Mercantile Bank", "TMBL", "generic"], ["RBL Bank", "RATN", "generic"], ["Bandhan Bank", "BDBL", "generic"],
  ["AU Small Finance Bank", "AUBL", "generic"], ["Saraswat Co-operative Bank", "SRCB", "generic"], ["Jammu & Kashmir Bank", "JAKA", "generic"],
];
export const SHORT: Record<string, string> = { "State Bank of India": "SBI" };
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
// The name the account gets: short for State Bank of India, as people write it.
export const bankShort = (bank: string) => SHORT[bank] ?? bank;
export const GENERIC_BANK = "Main bank account";

// The form's fields as fin.bank_ledger_save takes them.
export function bankArgs(f: FormData): { error: string } | { p_bank: string; p_kind: string; p_last4: string; p_ifsc: string | null; p_format: string } {
  const str = (k: string) => String(f.get(k) ?? "").trim();
  const hit = INDIAN_BANKS.find(([n]) => n === str("bank"));
  const last4 = str("last4"), ifsc = str("ifsc").toUpperCase().replace(/\s/g, "");
  if (!hit) return { error: "Choose the bank." };
  if (!/^\d{4}$/.test(last4)) return { error: "Enter the last 4 digits of the account number." };
  if (ifsc && !IFSC_RE.test(ifsc)) return { error: "IFSC is 11 characters: 4 letters, 0, then 6 letters or digits." };
  return { p_bank: bankShort(hit[0]), p_kind: str("kind") === "savings" ? "savings" : "current", p_last4: last4, p_ifsc: ifsc || null, p_format: hit[2] };
}
