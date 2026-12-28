import { Chip, type Tone } from "@/components/ui";

// The office's words for an application's state (the portal's own words speak to the applicant).
export const STATE_NAME: Record<string, string> = { draft: "Not sent", submitted: "To check", returned: "Sent back", under_review: "Being checked", verified: "Checked", rejected: "Not accepted", withdrawn: "Withdrawn" };
const TONE: Record<string, Tone> = { submitted: "info", returned: "warn", under_review: "violet", verified: "ok", rejected: "bad" };
export const AppChip = ({ status }: { status: string }) => <Chip tone={TONE[status] ?? "off"}>{STATE_NAME[status] ?? status}</Chip>;
