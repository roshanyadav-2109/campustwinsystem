// Registered tablets (0986). Safe to import from the proxy: constants and pure helpers only.
export const TABLET_COOKIE = "ops_dk";          // httpOnly, host-only: the tablet's long random key (the database keeps its SHA-256)
export const TABLET_KIND_COOKIE = "ops_dkind";  // httpOnly, host-only: gate | mess | hostel_desk | transport, so the proxy can limit paths
export type TabletKind = "gate" | "mess" | "hostel_desk" | "transport";

export const TABLET_KINDS: { key: TabletKind; label: string }[] = [
  { key: "gate", label: "Gate" }, { key: "mess", label: "Mess counter" }, { key: "hostel_desk", label: "Hostel desk" }, { key: "transport", label: "Bus" },
];
export const kindLabel = (k: string) => TABLET_KINDS.find((x) => x.key === k)?.label ?? k;

// The only pages a tablet session may open, by kind (the database limits the data too). Everything else goes back to the start page.
const COMMON = ["/device", "/auth/signout", "/api/visitor-photo"];
const BY_KIND: Record<TabletKind, string[]> = {
  gate: ["/gate", "/front-desk"],
  mess: ["/mess/meals"],
  hostel_desk: ["/hostel/desk"],
  transport: ["/transport/conductor"],
};
export const START: Record<TabletKind, string> = { gate: "/gate", mess: "/mess/meals", hostel_desk: "/hostel/desk", transport: "/transport/conductor" };

export function tabletPathOk(kind: string | undefined, path: string): boolean {
  const kinds = (kind && kind in BY_KIND ? [kind as TabletKind] : (Object.keys(BY_KIND) as TabletKind[]));
  const list = [...COMMON, ...kinds.flatMap((k) => BY_KIND[k])];
  return list.some((p) => path === p || path.startsWith(p + "/"));
}

/** Short wrong-PIN and lock texts (plain words, easy to translate later). */
export const TABLET_TEXT = {
  wrong: (left: number) => `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.`,
  locked: "PIN locked. Ask the office.",
  expired: "PIN has expired. Ask the office.",
  noPin: "No PIN yet. Ask the office.",
  wait: (s: number) => `Please wait ${Math.max(1, Math.ceil(s / 60))} min.`,
  device: "This tablet is not set up.",
  person: "Not allowed here.",
  code: "Wrong code. Ask the office for a new one.",
  tooMany: "Too many tries. Wait a little.",
  generic: "Could not sign in. Try again.",
};
