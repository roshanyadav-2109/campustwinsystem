// Tally exports are often UTF-16 (little-endian with a byte order mark). Turns the file bytes into text; plain UTF-8 passes through.
export function decodeTallyBytes(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  // UTF-16 without a mark: every other byte is zero in the first bytes
  if (b.length >= 4 && b[1] === 0 && b[3] === 0 && b[0] !== 0) return new TextDecoder("utf-16le").decode(b);
  const s = new TextDecoder("utf-8").decode(b);
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

// Master and voucher files can be sent together; the database reads either.
export const TALLY_PARTS = [["all", "Ledgers and vouchers in one file (for Eternity)"], ["masters", "Ledgers and opening balances only (for Tally, import first)"], ["vouchers", "Vouchers only (for Tally, import second)"]] as const;
export type TallyPart = (typeof TALLY_PARTS)[number][0];
