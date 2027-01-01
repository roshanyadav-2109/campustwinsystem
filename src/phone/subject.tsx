// A subject as a round coloured letter, as shares and funds have their logo in a list: the eye finds "Maths" by its colour before reading.
// The same subject has the same colour on every page.
const SOLID = ["#0f62fe", "#12803c", "#c2570c", "#4b3fc4", "#0e7480", "#8a5a00", "#3d6b0f", "#44546a"];
const KNOWN: [RegExp, number][] = [[/math|statist/i, 0], [/social|history|geograph|civic|politic/i, 4], [/comput|information|program|data/i, 3], [/scien|biolog|botan|zoolog|environ/i, 1], [/english/i, 2], [/hindi|sanskrit/i, 5], [/physic|electr|mechan/i, 7], [/chemis/i, 6]];
const MINOR = new Set(["and", "of", "the", "to", "in", "for", "with", "&", "a", "an"]);

function toneOf(name: string) {
  const known = KNOWN.find(([r]) => r.test(name));
  if (known) return known[1];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % SOLID.length;
}
/** Mathematics: M. Social Science: SS. */
const letters = (name: string) => name.split(/[\s/-]+/).filter((w) => w && !MINOR.has(w.toLowerCase())).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";

export function SubjectMark({ name, size = 42 }: { name: string; size?: number }) {
  return <i aria-hidden className="ph-subject" style={{ width: size, height: size, background: SOLID[toneOf(name)], fontSize: Math.round(size * 0.38) }}>{letters(name)}</i>;
}
