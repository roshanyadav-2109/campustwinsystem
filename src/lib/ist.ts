// India time, formatted by hand so the server and every browser show the same
// text whatever their own time zone or locale data (no hydration mismatch).
const IST = 5.5 * 3600_000;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "05 Dec, 04:30 pm" in India time. */
export function istShort(iso: string): string {
  const d = new Date(new Date(iso).getTime() + IST);
  const h = d.getUTCHours();
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]}, ${String(h % 12 || 12).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** "05 Dec 2026, 04:30 pm" in India time. */
export function istLong(iso: string): string {
  const d = new Date(new Date(iso).getTime() + IST);
  return istShort(iso).replace(",", ` ${d.getUTCFullYear()},`);
}

/** A datetime-local value ("2026-12-05T16:30"), read as India time, to an ISO instant. */
export function istInputToIso(v: string): string {
  return new Date(`${v.length === 16 ? v + ":00" : v}+05:30`).toISOString();
}
