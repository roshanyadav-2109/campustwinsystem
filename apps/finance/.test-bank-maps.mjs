// Bank statement readers: node apps/finance/.test-bank-maps.mjs (no server, no database)
import { parseDelimited } from "./src/lib/bank/csv.ts";
import { readXlsx } from "./src/lib/bank/xlsx.ts";
import { detectHeader, buildRows, parseDate, parseAmount } from "./src/lib/bank/maps.ts";
import zlib from "node:zlib";
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error("FAIL", m); } };

const samples = {
  hdfc: `Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n03/04/26,NEFT CR-ALPHA SCHOOL,N123,03/04/26,,"1,00,000.00","1,00,000.00"\n04/04/26,UPI-VENDOR,U9,04/04/26,"2,500.50",,"97,499.50"\n`,
  icici: `Transactions List - Account 123\n\nS No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )\n1,03/04/2026,03/04/2026,,NEFT/ALPHA,0.00,5000.00,5000.00\n2,04/04/2026,04/04/2026,000123,CHQ PAID,1000.00,0.00,4000.00\nTotal,,,,,1000,5000,\n`,
  sbi: `Account Name :,SOME TRUST\nAccount Number :,1234\n\nTxn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance\n03 Apr 2026,03 Apr 2026,BY TRANSFER-UPI,TXN1,,700.00,700.00\n05 Apr 2026,05 Apr 2026,TO TRANSFER,TXN2,200.00,,500.00\n`,
  axis: `SRL NO,Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL\n1,03-04-2026,,NEFT-X,0,1500.00,1500.00,100\n2,04-04-2026,555,CHQ,300.00,0,1200.00,100\n`,
  kotak: `Transaction Date,Value Date,Description,Chq/Ref No,Amount,Dr / Cr,Balance\n03-Apr-26,03-Apr-26,UPI IN,R1,"1,000.00",CR,"1,000.00 Cr"\n04-Apr-26,04-Apr-26,UPI OUT,R2,250.00,DR,"750.00 Cr"\n`,
  newestFirst: `Date,Narration,Debit,Credit,Balance\n05/04/2026,B,10,,90\n03/04/2026,A,,100,100\n`,
};
for (const [k, text] of Object.entries(samples)) {
  const rows = parseDelimited(text);
  const h = detectHeader(rows);
  ok(h, k + " header not found");
  if (!h) continue;
  const b = buildRows(rows, h.row, h.mapping);
  ok(b.rows.length === 2, `${k}: expected 2 rows, got ${b.rows.length} (${JSON.stringify(b.rows)})`);
  ok(b.rows[0].d === "2026-04-03" && b.rows[1].d.startsWith("2026-04-0"), k + " dates");
  ok(b.rows.every((r) => (r.dr > 0) !== (r.cr > 0)), k + " one side only");
  if (k === "hdfc") ok(b.rows[0].cr === 100000 && b.rows[1].dr === 2500.5 && b.rows[0].b === 100000, "hdfc amounts");
  if (k === "kotak") ok(b.rows[0].cr === 1000 && b.rows[1].dr === 250 && b.rows[1].b === 750, "kotak dr/cr");
  if (k === "sbi") ok(b.rows[0].cr === 700 && b.rows[1].r === "TXN2", "sbi");
  if (k === "icici") ok(b.skipped >= 1 && b.rows[1].r === "000123", "icici skips total line, keeps cheque no");
  if (k === "newestFirst") ok(b.reversed && b.rows[0].d === "2026-04-03", "newest first turned around");
}
ok(parseDate("31/02/2026") === null, "bad date refused");
ok(parseDate("45385") === "2024-04-03", "excel serial " + parseDate("45385"));
ok(parseAmount("(250.00)").n === -250 && parseAmount("1,000.00 Dr").side === "dr" && parseAmount("abc") === null, "amounts");

// .xlsx: build a small zip (one stored entry, others deflated) and read it back
function zip(files) {
  const parts = [], central = []; let off = 0;
  const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  const crc = (b) => { let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  for (const [name, data, deflate] of files) {
    const raw = Buffer.from(data), body = deflate ? zlib.deflateRawSync(raw) : raw, nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(crc(raw), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, body);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(crc(raw), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nm); off += 30 + nm.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const sheet = `<?xml version="1.0"?><worksheet><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>
<row r="2"><c r="A2"><v>46113</v></c><c r="B2" t="inlineStr"><is><t>NEFT &amp; CO</t></is></c><c r="C2"><v>0</v></c><c r="D2"><v>1250.5</v></c><c r="E2"><v>1250.5</v></c></row>
<row r="3"><c r="A3"><v>46114</v></c><c r="B3" t="s"><v>5</v></c><c r="C3"><v>100</v></c><c r="E3"><v>1150.5</v></c></row></sheetData></worksheet>`;
const sst = `<sst><si><t>Date</t></si><si><t>Narration</t></si><si><t>Debit</t></si><si><t>Credit</t></si><si><t>Balance</t></si><si><t>UPI OUT</t></si></sst>`;
const x = await readXlsx(zip([["xl/sharedStrings.xml", sst, false], ["xl/worksheets/sheet1.xml", sheet, true], ["docProps/app.xml", "<x/>", true]]));
const hx = detectHeader(x);
ok(hx, "xlsx header");
if (hx) {
  const bx = buildRows(x, hx.row, hx.mapping);
  ok(bx.rows.length === 2 && bx.rows[0].cr === 1250.5 && bx.rows[0].t === "NEFT & CO" && bx.rows[1].dr === 100, "xlsx rows " + JSON.stringify(bx.rows));
  ok(bx.rows[0].d === parseDate("46113"), "xlsx serial date " + bx.rows[0]?.d);
}

// 5,000-line parse speed (the browser does this, not the Worker)
const big = ["Date,Narration,Debit,Credit,Balance"];
for (let i = 0; i < 5000; i++) big.push(`${String(1 + (i % 28)).padStart(2, "0")}/04/2026,"UPI/${i}/X, Y",${i % 3 ? "" : i + ".25"},${i % 3 ? i + ".5" : ""},1000.00`);
const t0 = performance.now();
const brows = parseDelimited(big.join("\n"));
const bh = detectHeader(brows);
const bb = buildRows(brows, bh.row, bh.mapping);
ok(bb.rows.length === 5000, "5000 rows parsed: " + bb.rows.length);
console.log("5000 lines parsed in", Math.round(performance.now() - t0), "ms");
console.log(fails ? `${fails} FAILED` : "bank maps OK");
process.exit(fails ? 1 : 0);
