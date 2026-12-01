// Old Excel (.xls, BIFF8 inside an OLE2 container) reader, first worksheet, values only. No dependencies: loaded in the browser
// and by the node test. Many banks also save "xls" files that are really HTML tables, SpreadsheetML or tab text; readSheetFile
// (statement.ts) tells them apart from the first bytes. Numbers come back as text; a date cell is its Excel serial number,
// which parseDate in maps.ts understands.

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const f64 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);

export const isOle = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

// OLE2: find the "Workbook" (or "Book") stream.
function workbookStream(b: Uint8Array): Uint8Array {
  const ss = 1 << u16(b, 30), mss = 1 << u16(b, 32);
  const sectorAt = (n: number) => b.subarray(512 + n * ss, 512 + (n + 1) * ss);
  // The sector chain table (FAT): sector numbers from the header, then any extra table sectors.
  const fatSecs: number[] = [];
  for (let i = 0; i < 109; i++) { const s = u32(b, 76 + i * 4); if (s < 0xfffffffa) fatSecs.push(s); }
  let dif = u32(b, 68);
  for (let g = 0; dif < 0xfffffffa && g < 200; g++) {
    const sec = sectorAt(dif);
    for (let i = 0; i < ss / 4 - 1; i++) { const s = u32(sec, i * 4); if (s < 0xfffffffa) fatSecs.push(s); }
    dif = u32(sec, ss - 4);
  }
  const fat: number[] = [];
  for (const s of fatSecs) { const sec = sectorAt(s); for (let i = 0; i < ss / 4; i++) fat.push(u32(sec, i * 4)); }
  const chain = (start: number) => {
    const out: Uint8Array[] = [];
    for (let s = start, n = 0; s < 0xfffffffa && n < 1_000_000; s = fat[s] ?? 0xfffffffe, n++) out.push(sectorAt(s));
    return out;
  };
  const join = (parts: Uint8Array[], len?: number) => {
    const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    return len != null ? all.subarray(0, len) : all;
  };
  const dir = join(chain(u32(b, 48)));
  let root = { start: 0, size: 0 }, found: { start: number; size: number } | null = null;
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nlen = u16(dir, o + 64);
    if (!nlen) continue;
    let name = "";
    for (let i = 0; i < nlen / 2 - 1; i++) name += String.fromCharCode(u16(dir, o + i * 2));
    const ent = { start: u32(dir, o + 116), size: u32(dir, o + 120) };
    if (dir[o + 66] === 5) root = ent;
    if (!found && (name === "Workbook" || name === "Book")) found = ent;
  }
  if (!found) throw new Error("This old Excel file has no workbook inside. Save it as .xlsx or CSV.");
  const cutoff = u16(b, 56) | (u16(b, 58) << 16) || 4096;
  if (found.size >= cutoff) return join(chain(found.start), found.size);
  // Small streams live in the mini stream.
  const mini = join(chain(root.start), root.size);
  const miniFat: number[] = [];
  for (const sec of chain(u32(b, 60))) for (let i = 0; i < ss / 4; i++) miniFat.push(u32(sec, i * 4));
  const parts: Uint8Array[] = [];
  for (let s = found.start, n = 0; s < 0xfffffffa && n < 100_000; s = miniFat[s] ?? 0xfffffffe, n++) parts.push(mini.subarray(s * mss, (s + 1) * mss));
  return join(parts, found.size);
}

const num = (n: number) => String(Number(n.toPrecision(15)));
function rk(v: number): number {
  const mult = v & 1, int = v & 2;
  let n: number;
  if (int) n = (v | 0) >> 2;
  else { const buf = new DataView(new ArrayBuffer(8)); buf.setUint32(4, (v & 0xfffffffc) >>> 0, true); n = buf.getFloat64(0, true); }
  return mult ? n / 100 : n;
}

export function readXls(data: ArrayBuffer | Uint8Array): string[][] {
  const file = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!isOle(file)) throw new Error("This is not an old Excel (.xls) file.");
  const wb = workbookStream(file);

  // Records, with CONTINUE (0x3C) pieces kept apart (the shared string table needs the boundaries).
  type Rec = { id: number; o: number; len: number; cont: [number, number][] };
  const recs: Rec[] = [];
  for (let o = 0; o + 4 <= wb.length;) {
    const id = u16(wb, o), len = u16(wb, o + 2);
    if (id === 0x3c && recs.length) recs[recs.length - 1].cont.push([o + 4, len]);
    else recs.push({ id, o: o + 4, len, cont: [] });
    o += 4 + len;
  }

  // Shared strings.
  const shared: string[] = [];
  const sst = recs.find((r) => r.id === 0xfc);
  if (sst) {
    const chunks: [number, number][] = [[sst.o, sst.len], ...sst.cont];
    let ci = 0, pos = sst.o + 8, end = sst.o + sst.len;
    const unique = u32(wb, sst.o + 4);
    const next = () => { ci++; if (ci < chunks.length) { pos = chunks[ci][0]; end = pos + chunks[ci][1]; return true; } return false; };
    const byte = () => { if (pos >= end && !next()) return 0; return wb[pos++]; };
    for (let n = 0; n < unique && (pos < end || ci + 1 < chunks.length); n++) {
      const cch = byte() | (byte() << 8), flags = byte();
      const rich = flags & 8 ? byte() | (byte() << 8) : 0;
      const ext = flags & 4 ? u32(new Uint8Array([byte(), byte(), byte(), byte()]), 0) : 0;
      let wide = !!(flags & 1), s = "";
      for (let i = 0; i < cch; i++) {
        if (pos >= end) { if (!next()) break; wide = !!(wb[pos++] & 1); }   // a new piece restarts with its own width flag
        if (wide) { const lo = wb[pos++], hi = pos < end ? wb[pos++] : 0; s += String.fromCharCode(lo | (hi << 8)); }
        else s += String.fromCharCode(wb[pos++]);
      }
      for (let i = 0; i < rich * 4 + ext; i++) byte();
      shared.push(s);
    }
  }

  // First worksheet: the second BOF substream with type 0x10 (worksheet).
  const cells = new Map<number, Map<number, string>>();
  let inSheet = false, done = false;
  const put = (r: number, c: number, v: string) => { let row = cells.get(r); if (!row) cells.set(r, (row = new Map())); row.set(c, v); };
  for (let i = 0; i < recs.length && !done; i++) {
    const r = recs[i], o = r.o;
    if (r.id === 0x809) { if (u16(wb, o + 2) === 0x10 && !inSheet) inSheet = true; continue; }
    if (!inSheet) continue;
    switch (r.id) {
      case 0x0a: done = true; break;
      case 0xfd: put(u16(wb, o), u16(wb, o + 2), shared[u32(wb, o + 6)] ?? ""); break;
      case 0x203: put(u16(wb, o), u16(wb, o + 2), num(f64(wb, o + 6))); break;
      case 0x27e: put(u16(wb, o), u16(wb, o + 2), num(rk(u32(wb, o + 6)))); break;
      case 0xbd: {
        const row = u16(wb, o), first = u16(wb, o + 2), last = u16(wb, o + r.len - 2);
        for (let c = first, p = o + 4; c <= last; c++, p += 6) put(row, c, num(rk(u32(wb, p + 2))));
        break;
      }
      case 0x204: {                                          // LABEL (older text cell)
        const n = u16(wb, o + 6), wide = wb[o + 8] & 1;
        let s = ""; for (let k = 0; k < n; k++) s += wide ? String.fromCharCode(u16(wb, o + 9 + k * 2)) : String.fromCharCode(wb[o + 9 + k]);
        put(u16(wb, o), u16(wb, o + 2), s); break;
      }
      case 0x06:                                             // FORMULA: keep the cached number
        if (!(wb[o + 12] === 0xff && wb[o + 13] === 0xff)) put(u16(wb, o), u16(wb, o + 2), num(f64(wb, o + 6)));
        break;
    }
  }
  const rows: string[][] = [];
  for (const rn of [...cells.keys()].sort((a, b) => a - b)) {
    const row = cells.get(rn)!;
    const out: string[] = [];
    for (let c = 0; c <= Math.max(...row.keys()); c++) out.push((row.get(c) ?? "").trim());
    if (out.some((x) => x !== "")) rows.push(out);
  }
  return rows;
}
