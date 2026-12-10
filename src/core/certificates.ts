// Certificates: students and parents ask in CampusTwin, the office prepares and issues them in Eternity Desk (0946); the
// issued certificate shows here under Certificates, and anyone can check it from its QR code. Every edition shares this;
// migration, provisional degree and medium of instruction are for colleges and universities only (the database decides).
export type CertificateKind =
  | "transfer" | "bonafide" | "character" | "conduct" | "fee" | "migration" | "provisional_degree" | "medium_of_instruction";

export const KIND_LABEL: Record<CertificateKind, string> = {
  transfer: "Transfer certificate", bonafide: "Bonafide certificate", character: "Character certificate",
  conduct: "Conduct certificate", fee: "Fee certificate", migration: "Migration certificate",
  provisional_degree: "Provisional degree certificate", medium_of_instruction: "Medium of instruction certificate",
};
