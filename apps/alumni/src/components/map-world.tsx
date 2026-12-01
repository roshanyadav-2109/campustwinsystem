import Link from "next/link";

export type MapRow = { kind: string; city: string | null; country: string | null; lat: number | null; lng: number | null; n: number; member_id: number | null; name: string | null };

// Alumni by city on a plain world grid (no map tiles, no keys, no third party). Bubbles are city centres; a person appears as a pin
// only when they chose "show me on the map". Cities with fewer than 5 alumni are left out for everyone but the alumni office.
export function MapWorld({ rows, small }: { rows: MapRow[]; small: boolean }) {
  const cities = rows.filter((r) => r.kind === "city");
  const pins = rows.filter((r) => r.kind === "pin" && r.lat != null && r.lng != null);
  const placed = cities.filter((r) => r.lat != null && r.lng != null);
  const max = Math.max(1, ...placed.map((r) => Number(r.n)));
  const x = (lng: number) => lng + 180, y = (lat: number) => 90 - lat;
  return (
    <div>
      <svg viewBox="0 0 360 180" role="img" aria-label="Alumni by city" className="w-full rounded-[10px] border border-cx-line bg-cx-card">
        {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((g) => <line key={`v${g}`} x1={x(g)} x2={x(g)} y1={0} y2={180} stroke="currentColor" className="text-cx-line" strokeWidth={0.3} />)}
        {[-60, -30, 0, 30, 60].map((g) => <line key={`h${g}`} y1={y(g)} y2={y(g)} x1={0} x2={360} stroke="currentColor" className="text-cx-line" strokeWidth={0.3} />)}
        {placed.map((r) => (
          <circle key={`${r.city}-${r.country}`} cx={x(Number(r.lng))} cy={y(Number(r.lat))} r={1.4 + 4.2 * Math.sqrt(Number(r.n) / max)} className="fill-cx-text" fillOpacity={0.35}>
            <title>{`${r.city}: ${r.n}`}</title>
          </circle>
        ))}
        {pins.map((r) => <circle key={`p${r.member_id}`} cx={x(Number(r.lng))} cy={y(Number(r.lat))} r={0.9} className="fill-cx-text"><title>{r.name}</title></circle>)}
      </svg>
      <p className="mt-2 text-[12px] text-cx-faint">{small ? "All cities are shown." : "Cities with fewer than 5 alumni are not shown."} A city has a position only if it is a known city centre.</p>
      <ul className="mt-3 divide-y divide-cx-line rounded-[10px] border border-cx-line bg-cx-card text-[14px]">
        {cities.sort((a, b) => Number(b.n) - Number(a.n)).slice(0, 40).map((r) => (
          <li key={`${r.city}-${r.country}`} className="flex justify-between px-5 py-2"><Link href={`/directory?city=${encodeURIComponent(r.city ?? "")}`} className="font-medium text-cx-link hover:underline">{r.city}{r.country ? `, ${r.country}` : ""}</Link><span className="tabular-nums text-cx-muted">{r.n}</span></li>
        ))}
        {!cities.length && <li className="px-5 py-4 text-cx-muted">No city has enough alumni to show yet.</li>}
      </ul>
    </div>
  );
}
