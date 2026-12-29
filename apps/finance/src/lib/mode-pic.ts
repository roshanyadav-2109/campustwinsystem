import type { PicName } from "@/lib/pictures";
/** How money was paid, as a picture (fin.fee_receipt.mode). */
export const MODE_PIC: Record<string, PicName> = { cash: "money", cheque: "cheque", dd: "cheque", upi: "tablet", neft: "bank", card: "card", gateway: "card", loan: "salary", advance: "wallet" };
/** Short names for the tiles; the full ones stay in lists and on receipts. */
export const MODE_SHORT: Record<string, string> = { neft: "Bank transfer", gateway: "Online", loan: "Education loan", dd: "Demand draft" };
