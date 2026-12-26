// The class at a glance, above the students list (owner, 26 Dec 2026): section blocks, each with its own picture of the
// numbers. Girls and boys share one bar; attendance is a bar of today's marks; records show how complete they are.
export function RosterSummary({ total, girls, boys, words, marked, present, absent, photos, phones }: {
  total: number; girls: number; boys: number; words: [string, string] | string[]; marked: number; present: number; absent: number; photos: number; phones: number | null;
}) {
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const other = marked - present - absent;
  return (
    <div className="ct-rs">
      <section>
        <h2>Students</h2>
        <p className="ct-rs-big">{total}</p>
        {girls + boys > 0 && <>
          <div className="ct-rs-bar" role="img" aria-label={`${words[0]} ${girls}, ${words[1]} ${boys}`}>
            <i style={{ flexGrow: girls, background: "#6ea8fe" }} /><i style={{ flexGrow: boys, background: "#0b57d0" }} />
          </div>
          <ul><li><i style={{ background: "#6ea8fe" }} />{words[0]}<b>{girls}</b></li><li><i style={{ background: "#0b57d0" }} />{words[1]}<b>{boys}</b></li></ul>
        </>}
      </section>
      <section>
        <h2>Attendance today</h2>
        {marked ? <>
          <p className="ct-rs-big">{pct(present, marked)}%</p>
          <div className="ct-rs-bar" role="img" aria-label={`Present ${present}, absent ${absent}`}>
            <i style={{ flexGrow: present, background: "#0b57d0" }} />{other > 0 && <i style={{ flexGrow: other, background: "#a8c7fa" }} />}<i style={{ flexGrow: absent, background: "#e01a12" }} />
          </div>
          <ul><li><i style={{ background: "#0b57d0" }} />Present<b>{present}</b></li>{other > 0 && <li><i style={{ background: "#a8c7fa" }} />On leave<b>{other}</b></li>}<li><i style={{ background: "#e01a12" }} />Absent<b>{absent}</b></li></ul>
        </> : <p className="ct-rs-none">Not marked yet</p>}
      </section>
      <section>
        <h2>Records</h2>
        <dl>
          <div><dt>With photo</dt><dd>{photos} /{total}</dd><div className="ct-rs-line"><i style={{ width: `${pct(photos, total)}%` }} /></div></div>
          {phones != null && <div><dt>With phone</dt><dd>{phones} /{total}</dd><div className="ct-rs-line"><i style={{ width: `${pct(phones, total)}%` }} /></div></div>}
        </dl>
      </section>
    </div>
  );
}
