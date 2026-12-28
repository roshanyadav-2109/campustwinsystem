import { PhoneGroup, PhoneRow, PhoneStrip } from "@/phone/list";

type Person = { id: number; lead_id: number; name: string; small: string; state: React.ReactNode; actions: React.ReactNode };
/** One event on a phone: the count, the people to mark, then what and when. */
export function PhoneEvent({ registered, came, missed, people, about }: { registered: number; came: number; missed: number; people: Person[]; about: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <PhoneStrip items={[{ label: "Registered", value: registered, colour: "#3b63ea", href: "#people" }, { label: "Came", value: came, colour: "#16a765", href: "#people" }, { label: "Did not come", value: missed, colour: "#fb4766", href: "#people" }]} />
      <div id="people">
        {people.length > 0 ? (
          <PhoneGroup title="People" count={people.length}>
            {people.map((p) => (
              <li key={p.id} className="flex items-center gap-1 pr-3">
                <ul className="min-w-0 flex-1"><PhoneRow href={`/leads/${p.lead_id}`} name={p.name} small={<span>{p.small}</span>} below={p.state && <span className="mt-1 block">{p.state}</span>} /></ul>
                {p.actions}
              </li>
            ))}
          </PhoneGroup>
        ) : <p className="edge rounded-xl bg-white px-4 py-8 text-center text-[13.5px] text-cx-text-2">Nobody yet</p>}
      </div>
      {about}
    </div>
  );
}
