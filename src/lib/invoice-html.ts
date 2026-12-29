import type { Invoice } from "@/lib/billing-shared";
import { inr, dmy } from "@/lib/sales-shared";

// The invoice as one plain page that prints or saves as PDF from the browser (as the quote's price report does).
// Used by the console (Billing) and by the customer's own quote page.
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function two(n: number) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`; }
function three(n: number) { return n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? " " + two(n % 100) : ""}` : two(n); }
/** Indian words: 1,23,45,678.50 -> One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees and Fifty Paise */
export function rupeesInWords(amount: number): string {
  const r = Math.floor(amount), p = Math.round((amount - r) * 100);
  const parts: string[] = [];
  const crore = Math.floor(r / 1e7), lakh = Math.floor((r % 1e7) / 1e5), thousand = Math.floor((r % 1e5) / 1e3), rest = r % 1000;
  if (crore) parts.push(`${crore >= 100 ? three(crore) : two(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return `${parts.join(" ") || "Zero"} Rupees${p ? ` and ${two(p)} Paise` : ""} only`;
}

export function invoiceHtml(i: Invoice): string {
  const c = i.company, b = i.buyer;
  const tax = i.kind === "tax";
  const title = tax ? "Tax invoice" : "Proforma invoice";
  const taxRows = !(i.gst_pct > 0) ? "" : i.intra === true
    ? `<tr><td>CGST ${i.gst_pct / 2}%</td><td class="n">${esc(inr(i.cgst))}</td></tr><tr><td>SGST ${i.gst_pct / 2}%</td><td class="n">${esc(inr(i.sgst))}</td></tr>`
    : i.intra === false ? `<tr><td>IGST ${i.gst_pct}%</td><td class="n">${esc(inr(i.igst))}</td></tr>`
    : `<tr><td>GST ${i.gst_pct}% (CGST + SGST or IGST once both states are known)</td><td class="n">${esc(inr(i.gst))}</td></tr>`;
  const paid = i.payments.filter((p) => p.status === "cleared");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} ${esc(i.number)}</title>
<style>body{font:13.5px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#111;max-width:820px;margin:24px auto;padding:0 16px}h1{font-size:20px;margin:0}
.top{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #111;padding-bottom:12px;margin-bottom:14px}.muted{color:#555}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:12px 0}
.box{border:1px solid #ccc;border-radius:6px;padding:10px 12px}.box h3{margin:0 0 4px;font-size:12px;text-transform:none;color:#555;font-weight:600}
table{width:100%;border-collapse:collapse;margin-top:8px}th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-weight:600;background:#f6f6f6}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.tot td{font-weight:700;border-top:2px solid #111}.warn{border:1px dashed #b45309;color:#7c2d12;padding:8px 10px;border-radius:6px;margin:10px 0}button{margin:0 0 16px;padding:6px 12px}
@media print{button{display:none}body{margin:0}}</style></head><body>
<button onclick="window.print()">Print or save as PDF</button>
<div class="top"><div><h1>${esc(c.legal_name ?? "")}</h1><div class="muted">${esc(c.trade_name ? `${c.trade_name}. ` : "")}${esc(c.address ?? "")}</div>
<div class="muted">${c.gstin ? `GSTIN ${esc(c.gstin)}` : "GSTIN not set yet"}${c.pan ? ` · PAN ${esc(c.pan)}` : ""}${c.email ? ` · ${esc(c.email)}` : ""}${c.phone ? ` · ${esc(c.phone)}` : ""}</div></div>
<div style="text-align:right"><h1>${esc(title)}</h1><div><strong>${esc(i.number)}</strong></div><div class="muted">Date ${esc(dmy(i.issue_date))}</div><div class="muted">Due ${esc(dmy(i.due_date))}</div>
${i.proforma_number && tax ? `<div class="muted">Proforma ${esc(i.proforma_number)}</div>` : ""}</div></div>
${tax ? "" : `<div class="warn">This is a proforma invoice, not a tax invoice. A tax invoice follows${c.gstin ? "" : " once our GSTIN is registered"}. Input tax credit cannot be claimed on a proforma.</div>`}
<div class="grid"><div class="box"><h3>Bill to</h3><strong>${esc(b.name)}</strong><br>${esc(b.address ?? "")}${b.gstin ? `<br>GSTIN ${esc(b.gstin)}` : ""}${b.email ? `<br>${esc(b.email)}` : ""}</div>
<div class="box"><h3>Supply</h3>Place of supply: ${esc(i.place_of_supply ?? "not set")}<br>SAC ${esc(c.sac ?? "")}<br>Quote ${esc(i.quote)}${i.po_number ? `<br>PO ${esc(i.po_number)}` : ""}</div></div>
<table><thead><tr><th>Description</th><th>SAC</th><th class="n">Amount</th></tr></thead><tbody>
${i.lines.map((l) => `<tr><td>${esc(l.description)}${l.detail ? `<div class="muted">${esc(l.detail)}</div>` : ""}</td><td>${esc(c.sac ?? "")}</td><td class="n">${esc(inr(l.amount))}</td></tr>`).join("")}
</tbody></table>
<table><tbody><tr><td>Taxable value</td><td class="n">${esc(inr(i.taxable))}</td></tr>${taxRows}
<tr class="tot"><td>Total</td><td class="n">${esc(inr(i.total))}</td></tr>
${i.charges > 0 ? `<tr><td>Cheque return charges</td><td class="n">${esc(inr(i.charges))}</td></tr>` : ""}
${paid.length ? `<tr><td>Received${paid.some((p) => p.tds > 0) ? " (incl. TDS)" : ""}</td><td class="n">${esc(inr(i.money.cleared))}</td></tr>` : ""}
<tr><td><strong>Balance due</strong></td><td class="n"><strong>${esc(inr(Math.max(0, i.money.due)))}</strong></td></tr></tbody></table>
<p class="muted">Amount in words: ${esc(rupeesInWords(i.total))}.</p>
${c.bank_account_no ? `<div class="box"><h3>Pay by bank transfer (NEFT / RTGS / IMPS)</h3>${esc(c.bank_account_name ?? c.legal_name ?? "")} · Account ${esc(c.bank_account_no)} · IFSC ${esc(c.bank_ifsc ?? "")} · ${esc(c.bank_name ?? "")}${c.bank_branch ? `, ${esc(c.bank_branch)}` : ""}<br>Cheques and demand drafts in favour of ${esc(c.legal_name ?? "")}.</div>` : ""}
${paid.length ? `<h3>Receipts</h3><table><tbody>${paid.map((p) => `<tr><td>${esc(p.receipt_no ?? "")}</td><td>${esc(p.method === "test" ? "Online (TEST, no real money)" : p.method)}${p.instrument_no ? ` ${esc(p.instrument_no)}` : ""}${p.utr ? ` UTR ${esc(p.utr)}` : ""}</td><td>${esc(dmy(p.cleared_on))}</td><td class="n">${esc(inr(p.amount))}${p.tds > 0 ? ` + TDS ${esc(inr(p.tds))}` : ""}</td></tr>`).join("")}</tbody></table>` : ""}
<p class="muted">SMS and WhatsApp credits are not included. This is a computer-made invoice.</p>
</body></html>`;
}
