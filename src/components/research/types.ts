// Research records (1117): what the database gives, and the words for it.
export type Kind = "publication" | "patent" | "project" | "consultancy" | "award" | "scholar";
export type Person = { staff_id: number | null; name: string; role: string };
export type Item = {
  id: number; kind: Kind; sub: string | null; title: string; place: string | null; on_date: string; ends_on: string | null; status: string | null; doi: string | null; issn: string | null; isbn: string | null;
  indexing: string[]; number: string | null; level: string | null; amount: number | null; scholar_name: string | null; link: string | null; state: "waiting" | "confirmed" | "returned"; note: string | null;
  department_id: number | null; department: string | null; has_proof: boolean; mine: boolean; can_decide: boolean; can_change: boolean; money: boolean; entered: string | null; entered_id?: number | null; decided: string | null; decided_id?: number | null; people: Person[];
};
export type Setup = { me: number; all: boolean; money: boolean; department: number | null; heads: number[]; can_cell: boolean; cell: number[]; departments: { id: number; name: string }[]; staff: { id: number; name: string }[] };
export type Count = { year: string; kind: Kind; sub: string | null; department: string | null; records: number; indexed: number; amount: number | null };

export const KIND: Record<Kind, string> = { publication: "Publication", patent: "Patent", project: "Funded project", consultancy: "Consultancy", award: "Award", scholar: "PhD scholar" };
export const SUB: Record<string, string> = { journal: "Journal paper", conference: "Conference paper", book: "Book", chapter: "Book chapter", full_time: "Full time", part_time: "Part time", government: "Government", other_agency: "Other agency" };
export const STATUS: Record<string, string> = { filed: "Filed", published: "Published", granted: "Granted", ongoing: "Ongoing", completed: "Completed", registered: "Registered", coursework: "Coursework", research: "Research", submitted: "Thesis submitted", awarded: "PhD awarded", left: "Left" };
export const STAGES: Partial<Record<Kind, string[]>> = { patent: ["filed", "published", "granted"], project: ["ongoing", "completed"], consultancy: ["ongoing", "completed"], scholar: ["registered", "coursework", "research", "submitted", "awarded", "left"] };
export const INDEX: Record<string, string> = { scopus: "Scopus", wos: "Web of Science", ugc_care: "UGC-CARE", pubmed: "PubMed", ieee: "IEEE Xplore", other: "Other" };
export const LEVEL: Record<string, string> = { institution: "Institution", state: "State", national: "National", international: "International" };
export const ROLE: Record<string, string> = { lead: "principal investigator", co_guide: "co-guide" };
export const PLACE: Record<Kind, string> = { publication: "Journal, conference or publisher", patent: "Patent office", project: "Funding agency", consultancy: "Client", award: "Given by", scholar: "University" };
export const DATE: Record<Kind, string> = { publication: "Published on", patent: "Date", project: "Started on", consultancy: "Started on", award: "Received on", scholar: "Registered on" };
export const NUMBER: Record<Kind, string> = { publication: "Volume, issue and pages", patent: "Patent or application number", project: "Sanction number", consultancy: "Agreement number", award: "", scholar: "Registration number" };
/** a scholar is called by name; everything else by its title */
export const nameOf = (r: Item) => (r.kind === "scholar" ? r.scholar_name ?? r.title : r.title);
export const typeOf = (r: Pick<Item, "kind" | "sub">) => (r.kind === "publication" && r.sub ? SUB[r.sub] : KIND[r.kind]);
