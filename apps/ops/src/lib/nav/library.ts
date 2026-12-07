import type { NavEntry } from "@/lib/nav/types";
import { seesArea, writesArea, type OpsCtx } from "@/lib/context";

// Menu lines for library (owned by package D).
const sees = (c: OpsCtx) => seesArea(c, "library");
// the e-library, online use and public catalogue are for the whole institution: people who see every library branch
const wide = (c: OpsCtx) => c.modules.library && c.readAreas.includes("library");
const works = (c: OpsCtx) => writesArea(c, "library");

export const nav: NavEntry[] = [
  { href: "/library", icon: "library", label: "Library", group: "Library", order: 1, exact: true, show: sees },
  { href: "/library/desk", icon: "search", label: "Issue and return", group: "Library", order: 2, show: works },
  { href: "/library/loans", icon: "attendance", label: "Loans and fines", group: "Library", order: 3, show: sees },
  { href: "/library/catalogue", icon: "classes", label: "Catalogue", group: "Library", order: 4, show: sees },
  { href: "/library/holds", icon: "access", label: "Reservations", group: "Library", order: 5, show: sees },
  { href: "/library/door", icon: "students", label: "Entry and exit", group: "Library", order: 6, show: sees },
  { href: "/library/rfid", icon: "settings", label: "Tags and barcodes", group: "Library", order: 7, show: sees },
  { href: "/library/stock-check", icon: "overview", label: "Stock check", group: "Library", order: 8, show: sees },
  { href: "/library/reports", icon: "exams", label: "Library reports", group: "Library", order: 9, show: sees },
  { href: "/library/eresources", icon: "settings", label: "E-resources", group: "Library", order: 10, show: wide },
  { href: "/library/usage", icon: "exams", label: "Online use", group: "Library", order: 11, show: wide },
  { href: "/library/public", icon: "access", label: "Public catalogue", group: "Library", order: 12, show: wide },
];
