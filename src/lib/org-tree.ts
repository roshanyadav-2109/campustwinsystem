// The hierarchy chart, derived from roles and scopes (owner, 25 Dec 2026): nobody types in who reports to whom.
// Governing body, head, deputies, then the academic side (faculty > department > teachers, or class and subject
// teachers), the offices, and the other campuses. Pure functions: the database has already decided who is visible.
import type { Contact } from "@/lib/data/contacts";

export type OrgCard = { id: number; name: string; role: string; sub?: string; photo: string | null; gender: string | null; phone: string | null; also?: string };
// A node is one or more peers (cards), or with no cards a heading such as "Academic"; its kids report to it.
export type OrgNode = { key: string; title?: string; heading?: string; cards: OrgCard[]; kids: OrgNode[] };

type Person = { id: number; n: string; g?: string; p?: string; d?: string; ph?: string; here?: boolean };
type Post = { s: number; k: string; t?: string; d?: number; u?: number; g?: number; uni?: boolean; c?: number; n?: string };
type Teach = { s: number; d?: number; ct?: { l: string; o?: number; s?: string }[]; sub?: string[]; secs?: string[] };
export type TreeData = {
  mine?: boolean; he?: boolean; mtitle?: string; people: Person[]; posts?: Post[]; teach?: Teach[];
  units?: { id: number; parent?: number | null; name: string }[]; depts?: { id: number; unit?: number | null; name: string }[];
  programmes?: { id: number; dept?: number | null; name: string }[];
};

// Roles that only say how someone signs in: they never put a person in a team roster.
const LOGIN_ROLES = new Set(["management", "principal", "office"]);
const STAGES: Record<string, string> = { foundational: "Foundational stage", preparatory: "Preparatory stage", middle: "Middle stage", senior: "Senior stage", secondary: "Secondary stage" };
const UNIT_GROUPS: [string, string[]][] = [["Library", ["library"]], ["Mess", ["mess"]], ["Gate and security", ["gate"]], ["Front desk", ["front_desk"]], ["Stores and assets", ["store", "asset_store"]], ["Facilities", ["facility_zone"]]];

export function buildOrgTree(data: TreeData): OrgNode[] {
  const people = new Map(data.people.map((p) => [Number(p.id), p]));
  const posts = (data.posts ?? []).filter((p) => people.has(Number(p.s)));
  const teach = new Map((data.teach ?? []).filter((t) => people.has(Number(t.s))).map((t) => [Number(t.s), t]));
  const he = !!data.he;
  const byStaff = new Map<number, Post[]>();
  for (const p of posts) byStaff.set(p.s, [...(byStaff.get(p.s) ?? []), p]);
  const placed = new Set<number>();
  let seq = 0;

  const card = (id: number, role: string, sub?: string): OrgCard => {
    const p = people.get(id)!;
    placed.add(id);
    return { id, name: p.n, role, sub, photo: p.p ?? null, gender: p.g ?? null, phone: p.ph ?? null };
  };
  const node = (cards: OrgCard[], kids: OrgNode[] = [], title?: string): OrgNode => ({ key: `n${seq++}`, title, cards, kids });
  const leaf = (c: OrgCard) => node([c]);
  const byName = (a: number, b: number) => people.get(a)!.n.localeCompare(people.get(b)!.n);
  const uniq = (ids: number[]) => [...new Set(ids)];
  const holders = (keys: string[], filter: (p: Post) => boolean = () => true) => posts.filter((p) => keys.includes(p.k) && filter(p));
  // one card per person, titled by their first matching post
  const cardsOf = (list: Post[], role: (p: Post) => string, sub?: (p: Post) => string | undefined) => {
    const seen = new Set<number>();
    return list.filter((p) => !seen.has(p.s) && seen.add(p.s)).map((p) => card(p.s, role(p), sub?.(p)));
  };
  const desig = (id: number, fallback: string) => people.get(id)!.d ?? fallback;

  // ---- the top: governing body and heads ----
  const here = (p: Post) => !p.c;
  // a management login that also holds a real post (Vice-Chancellor, Registrar) is shown at that post only
  const realPost = (id: number) => (byStaff.get(id) ?? []).some((p) => ["head", "deputy_head", "registrar", "exams_head", "finance_head", "student_affairs", "dean", "dept_head", "principal"].includes(p.k));
  const governing = uniq([...holders(["governing"]).map((p) => p.s), ...holders(["management"]).map((p) => p.s).filter((id) => !realPost(id))]);
  const governingCards = governing.map((id) => card(id, (byStaff.get(id) ?? []).find((p) => p.k === "governing")?.t ?? data.mtitle ?? "Management"));

  const uniHeads = holders(["head"], (p) => !!p.uni && here(p));
  let localHeads = cardsOf(holders(["head"], (p) => !p.uni && here(p)), (p) => p.t!);
  if (!localHeads.length) {
    const headIds = new Set(uniHeads.map((p) => p.s));
    const busy = (id: number) => (byStaff.get(id) ?? []).some((p) => ["deputy_head", "registrar", "dean", "dept_head", "programme_coord"].includes(p.k));
    localHeads = cardsOf(holders(["principal"], (p) => !headIds.has(p.s) && !busy(p.s)), (p) => desig(p.s, "Principal"));
  }
  const topHeads = cardsOf(uniHeads, (p) => p.t!);
  const mainHeads = topHeads.length ? topHeads : localHeads;
  const campusHeads = topHeads.length ? localHeads : [];

  const deputies = (uni: boolean) => cardsOf(holders(["deputy_head"], (p) => here(p) && !!p.uni === uni), (p) => p.t!).map(leaf);

  // ---- academic ----
  const depts = data.depts ?? [];
  const units = data.units ?? [];
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const progName = new Map((data.programmes ?? []).map((g) => [g.id, g.name]));
  const progDept = new Map((data.programmes ?? []).map((g) => [g.id, g.dept ?? undefined]));

  const ctLabel = (t?: Teach) => (t?.ct?.length ? `${he ? "Class advisor" : "Class teacher"}, ${t.ct.map((c) => c.l).join(", ")}` : null);
  const teaching = (id: number) => holders(["faculty", "advisor"], (p) => here(p) && p.s === id).length > 0 || teach.has(id);
  const teacherIds = uniq([...holders(["faculty", "advisor"], here).map((p) => p.s), ...teach.keys()]).filter((id) => people.get(id)!.here && teaching(id)).sort(byName);

  function academicHE(): OrgNode[] {
    const deptOf = (id: number) => (byStaff.get(id) ?? []).find((p) => (p.k === "faculty" || p.k === "advisor") && p.d && here(p))?.d ?? teach.get(id)?.d;
    const faculty = new Map<number, number[]>(), loose: number[] = [];
    for (const id of teacherIds) {
      const d = deptOf(id);
      if (d && deptName.has(d)) faculty.set(d, [...(faculty.get(d) ?? []), id]); else loose.push(id);
    }
    const teacherLeaf = (id: number, sub?: string) => leaf(card(id, desig(id, (byStaff.get(id) ?? []).find((p) => p.k === "faculty")?.t ?? "Faculty"), sub));

    const deptNode = (d: { id: number; name: string }): OrgNode | null => {
      const heads = cardsOf(holders(["dept_head"], (p) => here(p) && p.d === d.id), (p) => p.t!, () => d.name);
      const headIds = new Set(heads.map((c) => c.id));
      const coords = cardsOf(holders(["programme_coord"], (p) => here(p) && (p.d === d.id || progDept.get(p.g!) === d.id)), (p) => p.t!, (p) => progName.get(p.g!) ?? d.name).map(leaf);
      const staff = (faculty.get(d.id) ?? []).filter((id) => !headIds.has(id)).map((id) => teacherLeaf(id, d.name));
      if (!heads.length && !coords.length && !staff.length) return null;
      return node(heads, [...coords, ...staff], d.name);
    };
    const deanCards = (unit: number) => cardsOf(holders(["dean"], (p) => here(p) && p.u === unit), (p) => p.t!, () => unitName.get(unit));
    const unitNode = (u: { id: number; name: string }): OrgNode | null => {
      const deans = deanCards(u.id);
      const kids = [...units.filter((x) => x.parent === u.id).map(unitNode), ...depts.filter((d) => d.unit === u.id).map(deptNode)].filter((n): n is OrgNode => !!n);
      return deans.length || kids.length ? node(deans, kids, u.name) : null;
    };
    const out = [
      ...units.filter((u) => !u.parent || !unitName.has(u.parent)).map(unitNode),
      ...depts.filter((d) => !d.unit || !unitName.has(d.unit)).map(deptNode),
      // deans and coordinators whose post names no faculty or department
      ...cardsOf(holders(["dean"], (p) => here(p) && !unitName.has(p.u!)), (p) => p.t!).map(leaf),
      ...cardsOf(holders(["dept_head", "programme_coord"], (p) => here(p) && !deptName.has(p.d!) && !progDept.get(p.g!)), (p) => p.t!).map(leaf),
    ].filter((n): n is OrgNode => !!n);
    if (loose.length) out.push(node([], loose.filter((id) => !placed.has(id)).map((id) => teacherLeaf(id)), "Other teachers"));
    return out.filter((n) => n.cards.length || n.kids.length);
  }

  function academicSchool(): OrgNode[] {
    const out: OrgNode[] = cardsOf(holders(["dean", "dept_head", "programme_coord"], here), (p) => p.t!, (p) => deptName.get(p.d!) ?? progName.get(p.g!) ?? unitName.get(p.u!)).map(leaf);

    const classTeachers = teacherIds.filter((id) => teach.get(id)?.ct?.length)
      .sort((a, b) => (teach.get(a)!.ct![0].o ?? 0) - (teach.get(b)!.ct![0].o ?? 0) || teach.get(a)!.ct![0].l.localeCompare(teach.get(b)!.ct![0].l, undefined, { numeric: true }));
    const stages = new Map<string, number[]>();
    for (const id of classTeachers) {
      const s = STAGES[teach.get(id)!.ct![0].s ?? ""] ?? "Other classes";
      stages.set(s, [...(stages.get(s) ?? []), id]);
    }
    const ctLeaf = (id: number) => leaf(card(id, `Class teacher, ${teach.get(id)!.ct!.map((c) => c.l).join(", ")}`));
    // by stage only when nobody takes classes in two stages, else one list in class order
    const oneStage = classTeachers.every((id) => new Set(teach.get(id)!.ct!.map((c) => c.s)).size === 1);
    if (classTeachers.length) out.push(node([], stages.size > 1 && oneStage ? [...stages].map(([s, ids]) => node([], ids.map(ctLeaf), s)) : classTeachers.map(ctLeaf), "Class teachers"));

    // each subject teacher once, under the subject they take most; their other subjects are on the card
    const subjects = new Map<string, number[]>();
    for (const id of teacherIds) {
      const main = teach.get(id)?.sub?.[0];
      if (main) subjects.set(main, [...(subjects.get(main) ?? []), id]);
    }
    if (subjects.size) {
      out.push(node([], [...subjects].sort(([a], [b]) => a.localeCompare(b)).map(([subject, ids]) =>
        node([], ids.map((id) => { const t = teach.get(id)!; return leaf(card(id, `Teaches ${t.sub!.join(", ")}`, t.secs?.join(", "))); }), subject)), "Subject teachers"));
    }
    const rest = teacherIds.filter((id) => !placed.has(id));
    if (rest.length) out.push(node([], rest.map((id) => leaf(card(id, desig(id, "Teacher")))), "Other teachers"));
    return out;
  }

  // ---- offices ----
  // a team: its heads in one box, the rest of the team under them; with no head, a heading over the team
  const team = (title: string, heads: OrgCard[], members: OrgCard[], extra: OrgNode[] = []): OrgNode | null => {
    const headIds = new Set(heads.map((c) => c.id));
    const kids = [...members.filter((c) => !headIds.has(c.id)).map(leaf), ...extra];
    return heads.length || kids.length ? node(heads, kids, title) : null;
  };
  const roster = (list: Post[]) => list.filter((p) => !(byStaff.get(p.s) ?? []).some((q) => LOGIN_ROLES.has(q.k)));
  const granted = (k: string, headRole: string, title: string, headTitle: string, memberTitle: string) => {
    const list = roster(holders([k]));
    return {
      heads: cardsOf(list.filter((p) => p.t === headRole), (p) => desig(p.s, headTitle), () => title),
      members: cardsOf(list.filter((p) => p.t !== headRole), (p) => desig(p.s, memberTitle), () => title),
    };
  };
  const unitRoster = (kinds: string[], title: string) => {
    const list = roster(holders(["unit"], (p) => kinds.includes(p.t!)));
    const role = (p: Post) => desig(p.s, `${title} ${p.uni ? "in-charge" : "staff"}`);
    return { heads: cardsOf(list.filter((p) => p.uni), role, (p) => p.n), members: cardsOf(list.filter((p) => !p.uni), role, (p) => p.n) };
  };

  function offices(uni: boolean, lowest: boolean): OrgNode[] {
    const at = (p: Post) => here(p) && (lowest ? (uni || !p.uni) : !!p.uni);
    const post = (keys: string[], sub: string) => cardsOf(holders(keys, at), (p) => p.t!, () => sub);
    const out: (OrgNode | null)[] = [];
    const finance = post(["finance_head"], "Accounts");
    const acc = lowest ? granted("accounts", "finance_head", "Accounts", "Finance head", "Accounts") : { heads: [], members: [] };
    out.push(team("Accounts", finance.length ? finance : acc.heads, finance.length ? [...acc.heads, ...acc.members] : acc.members));
    out.push(team("Exam cell", post(["exams_head"], "Exam cell"), post(["exams_deputy", "exams_staff", "revaluation"], "Exam cell")));
    const wardens = lowest ? [...cardsOf(holders(["warden"]), () => "Warden", (p) => p.n)] : [];
    const hostel = lowest ? unitRoster(["hostel", "block"], "Hostel") : { heads: [], members: [] };
    const wardenIds = new Set(wardens.map((c) => c.id));
    const hostelStaff = [...hostel.heads, ...hostel.members].filter((c) => !wardenIds.has(c.id));
    const affairs = post(["student_affairs"], "Student affairs");
    out.push(affairs.length ? team("Student affairs", affairs, [...wardens, ...hostelStaff]) : team("Hostel", [], [...wardens, ...hostelStaff]));
    if (!lowest) return out.filter((n): n is OrgNode => !!n);

    out.push(team("Office", [], [
      ...cardsOf(holders(["office_staff"], at), (p) => p.t!, () => "Office"),
      ...cardsOf(holders(["office"]), (p) => desig(p.s, "Office"), () => "Office"),
    ].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i)));
    const adm = granted("admissions", "adm_head", "Admissions", "Admissions head", "Admissions");
    out.push(team("Admissions", adm.heads, adm.members));
    const hr = granted("hr", "hr_head", "Human resources", "HR head", "Human resources");
    out.push(team("Human resources", hr.heads, hr.members));
    out.push(team("IT and setup", cardsOf(holders(["erp_coordinator"]), () => "ERP coordinator", () => "Logins and setup"), []));
    const routes = unitRoster(["route_group"], "Transport");
    const tHeads = cardsOf(holders(["transport_head"]), (p) => p.t ?? "Transport in-charge", () => "Transport");
    out.push(team("Transport", tHeads.length ? tHeads : routes.heads, [...(tHeads.length ? routes.heads : []), ...routes.members, ...cardsOf(holders(["driver"]), (p) => desig(p.s, "Transport staff"), () => "Transport")]));
    out.push(team("Health", cardsOf(holders(["medical_officer"]), () => (he ? "Medical officer" : "School nurse"), () => "Health"), []));
    for (const [title, kinds] of UNIT_GROUPS) {
      const u = unitRoster(kinds, title);
      out.push(team(title, u.heads, u.members));
    }
    out.push(team("Operations", cardsOf(roster(holders(["ops_head"])).filter((p) => p.t === "ops_head"), (p) => desig(p.s, "Operations head"), () => "Operations"), []));
    return out.filter((n): n is OrgNode => !!n);
  }

  function administration(uni: boolean, lowest: boolean, title = "Administration"): OrgNode | null {
    const registrar = cardsOf(holders(["registrar"], (p) => here(p) && (lowest ? (uni || !p.uni) : !!p.uni)), (p) => p.t!);
    const kids = offices(uni, lowest);
    return registrar.length || kids.length ? node(registrar, kids, title) : null;
  }

  // the two sides under the head who runs this campus
  const split = campusHeads.length > 0;
  const academicKids = he ? academicHE() : academicSchool();
  const academic = academicKids.length ? node([], academicKids, "Academic") : null;
  const admin = administration(!split, true);

  // ---- other campuses of the university ----
  const campusIds = uniq(posts.filter((p) => p.c).map((p) => p.c!));
  const campuses = campusIds.map((c) => {
    const list = posts.filter((p) => p.c === c);
    const name = list[0].n!;
    const heads = cardsOf(list.filter((p) => p.k === "head" || p.k === "campus_principal"), (p) => p.t ?? desig(p.s, "Principal"), () => name);
    const headIds = new Set(heads.map((x) => x.id));
    const others = cardsOf(list.filter((p) => !["head", "campus_principal"].includes(p.k)), (p) => p.t!, () => name).filter((x) => !headIds.has(x.id));
    return node(heads, others.map(leaf), name);
  }).sort((a, b) => a.title!.localeCompare(b.title!));
  const campusGroup = campuses.length ? node([], campuses, "Other campuses") : null;

  const lower = [academic, admin].filter((n): n is OrgNode => !!n);
  const underMain: (OrgNode | null)[] = [...deputies(true)];
  if (split) {
    underMain.push(node(campusHeads, [...deputies(false), ...lower], "This campus"));
    underMain.push(administration(false, false, "University offices"));
  } else underMain.push(...deputies(false), ...lower);
  underMain.push(campusGroup);

  // everyone at this institution is somewhere on the chart
  const rest = [...people.values()].filter((p) => p.here && !placed.has(p.id)).map((p) => p.id).sort(byName);
  if (rest.length) {
    const other = node([], rest.map((id) => leaf(card(id, desig(id, "Staff")))), "Other staff");
    if (admin) admin.kids.push(other); else underMain.push(other);
  }

  const main = underMain.filter((n): n is OrgNode => !!n);
  let body = mainHeads.length ? [node(mainHeads, main)] : main;
  if (governingCards.length) body = [node(governingCards, body, data.mtitle ?? "Management")];
  addAlso(body, ctLabel, teach);
  return body;
}

// Someone with several posts is on the chart once for each, and every card says what else they are.
function addAlso(roots: OrgNode[], ctLabel: (t?: Teach) => string | null, teach: Map<number, Teach>) {
  const all = new Map<number, Set<string>>(), cards: OrgCard[] = [];
  const label = (c: OrgCard) => (c.sub && !c.role.includes(c.sub) && !c.role.startsWith("Teaches") ? `${c.role}, ${c.sub}` : c.role.startsWith("Teaches") ? "Subject teacher" : c.role);
  const walk = (n: OrgNode) => { for (const c of n.cards) { cards.push(c); (all.get(c.id) ?? all.set(c.id, new Set()).get(c.id)!).add(label(c)); } n.kids.forEach(walk); };
  roots.forEach(walk);
  for (const c of cards) {
    const own = label(c);
    const rest = [...all.get(c.id)!].filter((l) => l !== own);
    const ct = ctLabel(teach.get(c.id));
    if (ct && !own.startsWith("Class") && !rest.some((l) => l.startsWith("Class"))) rest.push(ct);
    if (rest.length) c.also = rest.length > 2 ? `${rest.slice(0, 2).join("; ")} and ${rest.length - 2} more` : rest.join("; ");
  }
}

// A student or parent: their own chain only, one chart for each child, from the entries the database returned.
export function buildChain(contacts: Contact[], pictures: TreeData | null): { child: string | null; roots: OrgNode[] }[] {
  const people = new Map((pictures?.people ?? []).map((p) => [Number(p.id), p]));
  const children = [...new Map(contacts.map((c) => [c.for_student, c.student_name])).entries()];
  return children.map(([sid, child]) => {
    let seq = 0;
    const seen = new Set<string>();
    const list = contacts.filter((c) => c.for_student === sid && !seen.has(`${c.role}-${c.staff_id}`) && !!seen.add(`${c.role}-${c.staff_id}`));
    const used = new Set<Contact>();
    const take = (f: (c: Contact) => boolean) => list.filter((c) => !used.has(c) && f(c)).map((c) => (used.add(c), c));
    const card = (c: Contact): OrgCard => {
      const p = people.get(c.staff_id);
      return { id: c.staff_id, name: c.person, role: c.role, sub: c.unit ?? c.campus ?? undefined, photo: p?.p ?? null, gender: p?.g ?? c.gender ?? null, phone: c.work_phone };
    };
    const node = (cs: Contact[], kids: OrgNode[] = [], title?: string): OrgNode => ({ key: `s${sid}-${seq++}`, title, cards: cs.map(card), kids });
    const leaves = (cs: Contact[]) => cs.map((c) => node([c]));

    const governing = take((c) => c.role === "Head of the institution" || c.handles.startsWith("Governing"));
    const heads = take((c) => c.role === "Principal" || c.handles.startsWith("Head of the institution"));
    const deputies = take((c) => c.handles.startsWith("Deputy head"));
    const hods = take((c) => c.grp === "For you" && c.handles === "Department matters");
    const classTeachers = take((c) => c.role === "Class teacher");
    const mentors = take((c) => c.role === "Mentor");
    const subjects = take((c) => c.role.startsWith("Subject teacher"));
    const offices = take((c) => c.grp !== "For you" || c.role === "Warden");

    // Principal > HoD > class teacher > subject teachers, leaving out the steps this child does not have
    let mine: OrgNode[] = classTeachers.length ? [node(classTeachers, leaves(subjects))] : leaves(subjects);
    mine = [...mine, ...leaves(mentors)];
    if (hods.length) mine = [node(hods, mine)];
    const under = [...leaves(deputies), ...mine, ...(offices.length ? [node([], leaves(offices), "Offices")] : [])];
    let roots = heads.length ? [node(heads, under)] : under;
    if (governing.length) roots = [node(governing, roots)];
    return { child, roots };
  });
}
