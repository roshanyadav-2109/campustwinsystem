/** Paise as rupees; `whole` leaves the paise out where room is short. */
export const rupees = (paise: number, whole?: boolean) => `₹${(whole ? Math.floor(paise / 100) : paise / 100).toLocaleString("en-IN", { minimumFractionDigits: !whole && paise % 100 ? 2 : 0, maximumFractionDigits: whole ? 0 : 2 })}`;
/** A count the Indian way: 950, 45K, 18.3 lakh, 1.2 Cr. Rounded down, never more than there is. */
export function short(n: number) {
  const one = (x: number) => (Math.floor(x * 10) / 10).toLocaleString("en-IN");
  return n >= 1e7 ? `${one(n / 1e7)} Cr` : n >= 1e5 ? `${one(n / 1e5)} lakh` : n >= 1000 ? `${one(n / 1000)}K` : String(n);
}
