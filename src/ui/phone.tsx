import { countryName, countryOf, showPhone, splitPhone, telHref } from "@/lib/phone";

export function Flag({ iso, size = 18 }: { iso: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- a tiny picture, the same file for everyone
  return <img src={`/flags/${iso.toLowerCase()}.svg`} alt={countryName(iso)} title={countryName(iso)} width={size} height={Math.round((size * 2) / 3)} loading="lazy" className="ct-flag" />;
}
/** A phone number wherever one is shown: flag, country code, number; a tap calls it (`plain` for inside a button). */
export function Phone({ value, plain }: { value: string | null | undefined; plain?: boolean }) {
  if (!value?.trim()) return null;
  const p = splitPhone(value), known = p && countryOf(p.iso).lengths.includes(p.national.length);
  const inside = <>{known && <Flag iso={p.iso} />}<span>{showPhone(value)}</span></>;
  return plain || !p ? <span className="ct-phone">{inside}</span> : <a className="ct-phone" href={telHref(value)}>{inside}</a>;
}
