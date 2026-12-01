// Bank statement formats: node apps/finance/.test-bank-formats.mjs (no server, no database)
// One synthetic sample per preset bank (headers as in the preset notes), old .xls (BIFF8), HTML/SpreadsheetML "xls", multi-line
// narration, and a text PDF read through pdf.js.
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
// Source files import each other without ".ts" (the bundler resolves that); teach node the same.
register("./.test-ts-hook.mjs", import.meta.url);
const { detectHeader, buildRows, BANKS, parseAmount, parseDate } = await import("./src/lib/bank/maps.ts");
const { parseDelimited } = await import("./src/lib/bank/csv.ts");
const { readXls } = await import("./src/lib/bank/xls.ts");
const { readStatementFile, sniffKind } = await import("./src/lib/bank/statement.ts");
const { pdfRows } = await import("./src/lib/bank/pdftable.ts");
const { readPdfPieces } = await import("./src/lib/bank/pdf.ts");
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error("FAIL", m); } };

// style: "split" = debit and credit columns, "amt" = one amount + Dr/Cr column, "suffix" = amount with (Dr)/(Cr) text
const H = {
  sbi: ["Txn Date", "Value Date", "Description", "Ref No./Cheque No.", "Debit", "Credit", "Balance"],
  hdfc: ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"],
  icici: ["S No.", "Value Date", "Transaction Date", "Cheque Number", "Transaction Remarks", "Withdrawal Amount (INR )", "Deposit Amount (INR )", "Balance (INR )"],
  axis: ["SRL NO", "Tran Date", "CHQNO", "PARTICULARS", "DR", "CR", "BAL", "SOL"],
  kotak: ["Sl. No.", "Transaction Date", "Value Date", "Description", "Chq / Ref No.", "Amount", "Dr / Cr", "Balance"],
  yes: ["Transaction Date", "Value Date", "Description", "Reference no.", "Withdrawals", "Deposits", "Running Balance"],
  pnb: ["Txn Date", "Cheque No.", "Description", "Dr Amount", "Cr Amount", "Balance"],
  bob: ["Transaction Date", "Value Date", "Narration", "Cheque No.", "Debit", "Credit", "Balance"],
  canara: ["Txn Date", "Value Date", "Cheque No.", "Description", "Debit", "Credit", "Balance"],
  union: ["Date", "Transaction Id", "Remarks", "Amount(Rs.)", "Balance(Rs.)"],
  boi: ["Date", "Particulars", "Cheque No", "Debit", "Credit", "Balance"],
  indianbank: ["Post Date", "Value Date", "Narration", "Cheque No", "Debit", "Credit", "Balance"],
  centralbank: ["Date", "Narration", "Chq. No.", "Debit", "Credit", "Balance"],
  iob: ["Date", "Narration", "Cheque No", "Withdrawals", "Deposits", "Balance"],
  uco: ["Date", "Particulars", "Withdrawals", "Deposits", "Balance"],
  bom: ["Date", "Particulars", "Chq. No.", "Debit", "Credit", "Balance"],
  psb: ["Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  idfc: ["Transaction Date", "Value Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  indusind: ["Date", "Particulars", "Chq./Ref. No.", "Withdrawal", "Deposit", "Balance"],
  federal: ["Transaction Date", "Value Date", "Particulars", "Tran Type", "Tran ID", "Cheque Details", "Withdrawals", "Deposits", "Balance", "DR/CR"],
  southindian: ["Date", "Value Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  kvb: ["Txn Date", "Value Date", "Cheque No.", "Description", "Debit", "Credit", "Balance"],
  cub: ["Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  rbl: ["Transaction Date", "Transaction Details", "Cheque ID", "Value Date", "Withdrawals", "Deposits", "Balance"],
  dcb: ["Date", "Narration", "Cheque No.", "Value Date", "Debit", "Credit", "Balance"],
  bandhan: ["Transaction Date", "Value Date", "Description", "Cheque No. / Ref No.", "Debit", "Credit", "Balance"],
  au: ["Date", "Value Date", "Narration", "Chq/Ref No.", "Debit", "Credit", "Balance"],
  equitas: ["Date", "Value Date", "Description", "Cheque / Ref No.", "Debit", "Credit", "Balance"],
  ujjivan: ["Date", "Value Date", "Narration", "Chq / Ref No.", "Debit", "Credit", "Balance"],
  karnataka: ["Date", "Value Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  saraswat: ["Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  cosmos: ["Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  tjsb: ["Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
  coop: ["Date", "Particulars", "Cheque No.", "Debit", "Credit", "Balance"],
};
const DATEFMT = { hdfc: (d) => `${d}/04/26`, sbi: (d, m) => `${d} Apr 2026`, kotak: (d) => `${d}-Apr-26`, union: (d) => `${d}-04-2026` };
for (const b of BANKS) {
  if (b.id === "generic") continue;
  const head = H[b.id];
  ok(head, "no sample for " + b.id);
  if (!head) continue;
  const hasSplit = head.some((h) => /withdraw|debit|^dr/i.test(h));
  const hasAmt = head.some((h) => /^amount/i.test(h));
  const fmtD = DATEFMT[b.id] ?? ((d) => `${d}/04/2026`);
  const lines = [];
  const mk = (kind, day, narr, ref, amt) => {
    const cells = head.map((h) => {
      if (/sl\.? ?no|s no|srl/i.test(h)) return "1";
      if (/value/i.test(h)) return fmtD(day);
      if (/date/i.test(h)) return fmtD(day);
      if (/narr|part|desc|remarks|details$/i.test(h) && !/cheque/i.test(h)) return narr;
      if (/chq|cheque|ref|tran id|transaction id/i.test(h) && !/tran type/i.test(h)) return ref;
      if (/tran type|sol/i.test(h)) return "TFR";
      if (/^dr \/ cr|^dr\/cr/i.test(h)) return kind === "cr" ? "CR" : "DR";
      if (/balance|^bal/i.test(h)) return "10,000.00";
      if (hasAmt && /^amount/i.test(h)) return b.id === "union" ? `${amt} (${kind === "cr" ? "Cr" : "Dr"})` : amt;
      if (/withdraw|debit|^dr/i.test(h)) return kind === "dr" ? amt : "";
      if (/deposit|credit|^cr/i.test(h)) return kind === "cr" ? amt : "";
      return "";
    });
    return cells.map((c) => (c.includes(",") ? `"${c}"` : c)).join(",");
  };
  lines.push("Account Statement for A/C 000123,,,", ",,,", head.join(","));
  lines.push(mk("cr", "03", "NEFT IN ALPHA", "N123", "1,50,000.00"), mk("dr", "05", "CHQ PAID VENDOR", "000456", "2,500.50"));
  const rows = parseDelimited(lines.join("\n"));
  const h = detectHeader(rows, b.id);
  ok(h, b.id + " header not found");
  if (!h) continue;
  ok(h.mapping.date != null && h.mapping.desc != null && (h.mapping.amount != null || (h.mapping.debit != null && h.mapping.credit != null)), `${b.id} mapping ${JSON.stringify(h.mapping)}`);
  const r = buildRows(rows, h.row, h.mapping).rows;
  ok(r.length === 2, `${b.id}: rows ${r.length}`);
  if (r.length === 2) {
    ok(r[0].d === "2026-04-03" && r[0].cr === 150000 && r[1].dr === 2500.5 && r[1].d === "2026-04-05", `${b.id}: values ${JSON.stringify(r)}`);
    ok(r[0].t.includes("NEFT"), `${b.id}: narration ${r[0].t}`);
    ok(r[1].r === "000456" || h.mapping.ref == null, `${b.id}: ref ${r[1].r}`);
    ok(r[0].b === 10000 || h.mapping.balance == null, `${b.id}: balance ${r[0].b}`);
  }
}
ok(BANKS.length >= 35 && BANKS.filter((b) => !b.verified).length >= 25, "presets count");

// Dr/Cr suffix on balance and amount, bracketed
ok(parseAmount("1,000.00 (Dr)").side === "dr" && parseAmount("500 Cr.").side === "cr" && parseAmount("(250.00)").n === -250, "dr/cr suffixes");
ok(parseDate("Apr 03, 2026") === "2026-04-03" && parseDate("03042026") === "2026-04-03" && parseDate("03 April 2026") === "2026-04-03" && parseDate("03-04-2026 10:22:01") === "2026-04-03", "date formats");

// Narration over several lines
{
  const rows = parseDelimited(["Date,Narration,Debit,Credit,Balance", "03/04/2026,UPI/12345/ALPHA,,100.00,100.00", ",TRADERS PVT LTD/ref 77,,,", ",,,,", "04/04/2026,CHQ,10.00,,90.00", "Closing Balance,,,,90.00", "Page 1 of 2,,,,"].join("\n"));
  const h = detectHeader(rows); const b = buildRows(rows, h.row, h.mapping);
  ok(b.rows.length === 2 && b.rows[0].t === "UPI/12345/ALPHA TRADERS PVT LTD/ref 77" && b.rows[1].t === "CHQ", "multi-line narration " + JSON.stringify(b.rows));
}

// ---- .xls (BIFF8 in OLE2) built by hand
const le16 = (n) => [n & 255, (n >> 8) & 255], le32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const rec = (id, body) => [...le16(id), ...le16(body.length), ...body];
const f64 = (n) => [...new Uint8Array(new Float64Array([n]).buffer)];
function sstRecs(strs) {
  // strings 8-bit; the long one is split across a CONTINUE record (which restarts with a flag byte)
  const body = [...le32(strs.length), ...le32(strs.length)];
  let cont = null;
  for (const s of strs) {
    const bytes = [...Buffer.from(s, "latin1")];
    if (s.length > 20) { body.push(...le16(s.length), 0, ...bytes.slice(0, 10)); cont = [0, ...bytes.slice(10)]; }
    else body.push(...le16(s.length), 0, ...bytes);
  }
  // if a split string exists it must be the last one
  return rec(0xfc, body) + "" === "" ? [] : [...rec(0xfc, body), ...(cont ? rec(0x3c, cont) : [])];
}
function xlsBytes(table) {
  const strs = [], idx = new Map();
  const si = (s) => { if (!idx.has(s)) { idx.set(s, strs.length); strs.push(s); } return idx.get(s); };
  const cells = [];
  table.forEach((row, r) => row.forEach((v, c) => {
    if (v === "" || v == null) return;
    if (typeof v === "number") cells.push(...(Number.isInteger(v) && v < 1e6 ? rec(0x27e, [...le16(r), ...le16(c), ...le16(0), ...le32(((v << 2) | 2) >>> 0)]) : rec(0x203, [...le16(r), ...le16(c), ...le16(0), ...f64(v)])));
    else cells.push(...rec(0xfd, [...le16(r), ...le16(c), ...le16(0), ...le32(si(v))]));
  }));
  // longest string last so a split string is the final one in the table
  const order = [...strs].sort((a, b) => a.length - b.length);
  const remap = new Map(order.map((s, i) => [idx.get(s), i]));
  const cells2 = [];
  table.forEach((row, r) => row.forEach((v, c) => {
    if (v === "" || v == null) return;
    if (typeof v === "number") cells2.push(...(Number.isInteger(v) && v < 1e6 ? rec(0x27e, [...le16(r), ...le16(c), ...le16(0), ...le32(((v << 2) | 2) >>> 0)]) : rec(0x203, [...le16(r), ...le16(c), ...le16(0), ...f64(v)])));
    else cells2.push(...rec(0xfd, [...le16(r), ...le16(c), ...le16(0), ...le32(order.indexOf(v))]));
  }));
  void remap; void cells;
  const wb = [...rec(0x809, [...le16(0x600), ...le16(5), ...le16(0), ...le16(0), ...le32(0), ...le32(0)]), ...sstRecs(order), ...rec(0x0a, []),
    ...rec(0x809, [...le16(0x600), ...le16(0x10), ...le16(0), ...le16(0), ...le32(0), ...le32(0)]), ...cells2, ...rec(0x0a, [])];
  while (wb.length < 4096) wb.push(0);
  const nsec = Math.ceil(wb.length / 512);
  const file = Buffer.alloc(512 * (2 + nsec + 1), 0xff);
  file.fill(0, 0, 512);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(file, 0);
  file.writeUInt16LE(0x3e, 24); file.writeUInt16LE(3, 26); file.writeUInt16LE(0xfffe, 28); file.writeUInt16LE(9, 30); file.writeUInt16LE(6, 32);
  file.writeUInt32LE(1, 44); file.writeUInt32LE(1, 48); file.writeUInt32LE(4096, 56); file.writeUInt32LE(0xfffffffe, 60); file.writeUInt32LE(0xfffffffe, 68);
  for (let i = 0; i < 109; i++) file.writeUInt32LE(i === 0 ? 0 : 0xffffffff, 76 + i * 4);
  const sec = (n) => 512 + n * 512;
  // FAT in sector 0
  const fatOff = sec(0);
  file.fill(0xff, fatOff, fatOff + 512);
  file.writeUInt32LE(0xfffffffd, fatOff); file.writeUInt32LE(0xfffffffe, fatOff + 4);
  for (let i = 0; i < nsec; i++) file.writeUInt32LE(i === nsec - 1 ? 0xfffffffe : 2 + i + 1, fatOff + (2 + i) * 4);
  // directory in sector 1
  const dOff = sec(1); file.fill(0, dOff, dOff + 512);
  const ent = (o, name, type, start, size) => { for (let i = 0; i < name.length; i++) file.writeUInt16LE(name.charCodeAt(i), dOff + o + i * 2); file.writeUInt16LE((name.length + 1) * 2, dOff + o + 64); file[dOff + o + 66] = type; file.writeUInt32LE(start, dOff + o + 116); file.writeUInt32LE(size, dOff + o + 120); };
  ent(0, "Root Entry", 5, 0xfffffffe, 0); ent(128, "Workbook", 2, 2, wb.length);
  Buffer.from(wb).copy(file, sec(2));
  return new Uint8Array(file.subarray(0, sec(2) + nsec * 512));
}
{
  const t = [["Account statement", "", "", "", "", ""], ["Date", "Narration", "Chq./Ref.No.", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"],
    [46113, "NEFT CR-ALPHA SCHOOL FEE COLLECTION FROM PARENTS", "N1", "", 1250.5, 1250.5], [46114, "UPI OUT", "R2", 100, "", 1150.5]];
  const bytes = xlsBytes(t);
  ok(sniffKind(bytes) === "xls", "xls sniff");
  const rows = readXls(bytes);
  ok(rows.length === 4 && rows[1][0] === "Date" && rows[2][1].startsWith("NEFT CR-ALPHA SCHOOL FEE"), "xls rows " + JSON.stringify(rows));
  const h = detectHeader(rows, "hdfc"); const b = buildRows(rows, h.row, h.mapping);
  ok(b.rows.length === 2 && b.rows[0].cr === 1250.5 && b.rows[1].dr === 100 && b.rows[0].d === parseDate("46113") && b.rows[0].b === 1250.5, "xls build " + JSON.stringify(b.rows));
  const via = await readStatementFile(bytes);
  ok(via.kind === "xls" && via.rows.length === 4, "readStatementFile xls");
}

// ---- HTML table and SpreadsheetML saved as .xls
{
  const html = `<html><body><table><tr><td>Statement</td></tr></table><table border=1><tr><th>Date</th><th>Narration</th><th>Debit</th><th>Credit</th><th>Balance</th></tr>
<tr><td>03/04/2026</td><td>UPI&nbsp;IN<br>ALPHA &amp; CO</td><td></td><td>1,000.00</td><td>1,000.00</td></tr><tr><td>04/04/2026</td><td>CHQ</td><td>200.00</td><td></td><td>800.00</td></tr></table></body></html>`;
  const r = await readStatementFile(new TextEncoder().encode(html));
  ok(r.kind === "html", "html sniff");
  const h = detectHeader(r.rows); const b = buildRows(r.rows, h.row, h.mapping);
  ok(b.rows.length === 2 && b.rows[0].t === "UPI IN ALPHA & CO" && b.rows[0].cr === 1000, "html rows " + JSON.stringify(b.rows));
  const ml = `<?xml version="1.0"?><Workbook xmlns:ss="x"><Worksheet><Table><Row><Cell><Data>Date</Data></Cell><Cell><Data>Narration</Data></Cell><Cell><Data>Debit</Data></Cell><Cell><Data>Credit</Data></Cell></Row>
<Row><Cell><Data>03/04/2026</Data></Cell><Cell><Data>X</Data></Cell><Cell ss:Index="4"><Data>5.00</Data></Cell></Row></Table></Worksheet></Workbook>`;
  const m = await readStatementFile(new TextEncoder().encode(ml));
  const hm = detectHeader(m.rows); const bm = buildRows(m.rows, hm.row, hm.mapping);
  ok(bm.rows.length === 1 && bm.rows[0].cr === 5, "spreadsheetml " + JSON.stringify(bm.rows));
}

// ---- text PDF (hand-made, read by pdf.js in node)
function pdfBytes(lines) {
  const ops = [];
  for (const [y, cells] of lines) for (const [x, s] of cells) ops.push(`BT /F1 9 Tf ${x} ${y} Td (${s.replace(/[()\\]/g, "\\$&")}) Tj ET`);
  const content = ops.join("\n");
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
{
  const X = { date: 40, narr: 110, ref: 300, dr: 380, cr: 450, bal: 515 };
  const lines = [[800, [[40, "Statement of account for 000123"]]], [780, [[X.date, "Date"], [X.narr, "Narration"], [X.ref, "Chq./Ref.No."], [X.dr, "Withdrawal"], [X.cr, "Deposit"], [X.bal, "Balance"]]]];
  const data = [["03/04/26", "UPI/1/ALPHA TRADERS", "U1", "", "1000.00", "1000.00"], ["", "PRIVATE LIMITED", "", "", "", ""], ["04/04/26", "CHQ PAID", "000789", "200.00", "", "800.00"]];
  let y = 760;
  for (const d of data) { lines.push([y, [[X.date, d[0]], [X.narr, d[1]], [X.ref, d[2]], [X.dr, d[3]], [X.cr, d[4]], [X.bal, d[5]]].filter((c) => c[1]) ]); y -= 14; }
  for (let i = 0; i < 6; i++) { lines.push([y, [[X.date, `${String(5 + i).padStart(2, "0")}/04/26`], [X.narr, "FILLER " + i], [X.dr, "1.00"], [X.bal, "700.00"]]]); y -= 14; }
  const worker = pathToFileURL(fileURLToPath(new URL("./node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url))).href;
  const pieces = await readPdfPieces(pdfBytes(lines), worker);
  ok(pieces.length > 20, "pdf pieces " + pieces.length);
  const r = pdfRows(pieces);
  const h = detectHeader(r.rows, "generic");
  ok(h, "pdf header " + JSON.stringify(r.rows.slice(0, 3)) + " edges " + r.edges);
  if (h) {
    const b = buildRows(r.rows, h.row, h.mapping);
    ok(b.rows.length === 8, "pdf rows " + b.rows.length + JSON.stringify(b.rows.slice(2))); ok( b.rows[0].cr === 1000 && b.rows[0].t === "UPI/1/ALPHA TRADERS PRIVATE LIMITED" && b.rows[1].dr === 200 && b.rows[1].r === "000789", "pdf build " + JSON.stringify(b.rows.slice(0, 2)));
  }
  let msg = ""; try { pdfRows([]); } catch (e) { msg = e.message; }
  ok(/scan/.test(msg), "scanned pdf message");
}

console.log(fails ? `${fails} FAILED` : "bank formats OK");
process.exit(fails ? 1 : 0);
