// Package E: consent purposes a student gives per drive (DPDP: one purpose each, withdrawable at any time).
export const CONSENT_SCOPES: { code: "profile_share" | "resume_share" | "contact_share"; label: string; note: string }[] = [
  { code: "profile_share", label: "Share my profile with this company", note: "Name, programme, batch and the academic fields your institution has chosen. Without this the company sees nothing about you." },
  { code: "resume_share", label: "Share my resume", note: "The resume you applied with." },
  { code: "contact_share", label: "Share my email and phone", note: "Only after you are shortlisted, and only if your institution allows it." },
];
export const DATA_REQUEST_KIND: Record<string, string> = { export: "Copy of my data", erase: "Erase my data" };
export const DATA_REQUEST_STATUS: Record<string, string> = { open: "Waiting", done: "Done", rejected: "Refused" };
