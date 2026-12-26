import { Face } from "@/ui/parts";

// A person's details in the side panel (owner, 26 Dec 2026): on the white panel, no grey boxes, no buttons that make no
// sense on a computer. The picture and name at the top; then short sections, each a small grey title and its rows.
// People (father, mother, guardian) are one line each: the name with their role beside it, their phone and email under.
export type ContactRow = [label: string, value: React.ReactNode];
export type ContactPerson = { name: string; role: string; lines: React.ReactNode[] };

export function ContactCard({ name, photo, gender, sub, people = [], peopleTitle = "Parents", sections }: {
  name: string; photo?: string | null; gender?: string | null; sub?: React.ReactNode;
  people?: ContactPerson[]; peopleTitle?: string;
  sections: { title: string; rows: ContactRow[] }[];
}) {
  const secs = sections.map((s) => ({ ...s, rows: s.rows.filter(([, v]) => v != null && v !== "" && v !== false) })).filter((s) => s.rows.length);
  return (
    <div className="ct-contact">
      <div className="ct-contact-top">
        <Face name={name} photo={photo} gender={gender} official={false} size={64} />
        <div><h3>{name}</h3>{sub && <p>{sub}</p>}</div>
      </div>
      {people.length > 0 && (
        <section>
          <h4>{peopleTitle}</h4>
          <ul className="ct-contact-people">
            {people.map((p, i) => (
              <li key={i}>
                <b>{p.name}<small>{p.role}</small></b>
                {p.lines.filter(Boolean).map((l, j) => <span key={j}>{l}</span>)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {secs.map((s) => (
        <section key={s.title}>
          <h4>{s.title}</h4>
          <dl className="ct-contact-rows">
            {s.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </section>
      ))}
    </div>
  );
}
