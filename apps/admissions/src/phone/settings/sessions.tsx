/** Admission sessions on a phone. */
export function PhoneSessions({ rows }: { rows: { id: number; name: string; people: number; admitted: number; state: React.ReactNode; actions: React.ReactNode }[] }) {
  return (
    <ul className="divide-y divide-cx-line">
      {rows.map((r) => (
        <li key={r.id} className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-3"><p className="text-[16px] font-semibold">{r.name}</p>{r.state}</div>
          <p className="mt-0.5 text-[13px] text-cx-text-2">{r.people} enquiries, {r.admitted} admitted</p>
          <div className="mt-3 flex gap-2 empty:hidden">{r.actions}</div>
        </li>
      ))}
    </ul>
  );
}
