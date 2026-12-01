// Safe template rendering. A template is plain text: subject, heading, body (paragraphs separated by a
// blank line), button label. Only the fixed variable list below can be used; everything is inserted as
// text (escaped later by the layout), so a template or a message can never inject HTML or expressions.

import { renderEmail, timelineFor, type EmailInput } from "../email-layout";

export const VARIABLES = [
  "ref", "subject", "requester_name", "institution", "agent_name", "message", "expected_by",
  "track_url", "reopen_url", "csat_url", "address", "support_email", "reopen_days",
] as const;
export type VarName = (typeof VARIABLES)[number];
export type Vars = Partial<Record<VarName, string>>;

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

// Unknown names are left out (empty), never evaluated.
export function fill(src: string, vars: Vars): string {
  return src.replace(VAR_RE, (_m, k: string) => ((VARIABLES as readonly string[]).includes(k) ? (vars[k as VarName] ?? "") : ""));
}

export function unknownVars(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(VAR_RE)) if (!(VARIABLES as readonly string[]).includes(m[1]) && !out.includes(m[1])) out.push(m[1]);
  return out;
}

export type TemplateRow = {
  key: string; subject: string; heading: string; body: string; button_label: string | null;
  show_timeline: boolean; enabled: boolean;
};

export type Branding = { name: string; logoUrl?: string | null; color?: string | null; address?: string | null; supportEmail?: string | null; privacyUrl?: string | null };

export type RenderCtx = {
  vars: Vars;
  branding: Branding;
  status: string;            // ticket status, for the timeline
  statusLabel?: string;
  confidential?: boolean;    // confidential tickets never carry content
  automatic?: boolean;
};

// Keys that are sent to the person who wrote in, and which button each uses.
const BUTTON_URL: Record<string, "track_url" | "reopen_url" | "csat_url" | null> = {
  ack: "track_url", agent_reply: "track_url", status_in_progress: "track_url", status_waiting: "track_url",
  status_resolved: "reopen_url", csat_request: "csat_url", escalation_internal: null,
  statutory_notice: "track_url", committee_notice: null, decision_notice: "track_url", appeal_notice: "track_url",
  rejected_unknown_sender: null,
};

export function renderTemplate(t: TemplateRow, c: RenderCtx): { subject: string; html: string; text: string } {
  const vars: Vars = { ...c.vars };
  // Confidential: only reference, stage and link. The message variable is removed even if a template asks for it.
  if (c.confidential) { vars.message = ""; vars.subject = "Confidential request"; }
  const subject = fill(t.subject, vars).replace(/[\r\n]+/g, " ").trim().slice(0, 250);
  const paragraphs = fill(t.body, vars).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const btnKey = BUTTON_URL[t.key] ?? null;
  const btnUrl = btnKey ? vars[btnKey] : "";
  const input: EmailInput = {
    institution: { name: c.branding.name, logoUrl: c.branding.logoUrl, color: c.branding.color, address: c.branding.address, supportEmail: c.branding.supportEmail },
    preheader: paragraphs[0]?.slice(0, 110),
    heading: fill(t.heading, vars),
    paragraphs,
    reference: vars.ref ? { ref: vars.ref, statusLabel: c.statusLabel ?? null, expectedBy: vars.expected_by || null, subjectLine: c.confidential ? null : vars.subject || null } : undefined,
    timeline: t.show_timeline ? timelineFor(c.status) : undefined,
    button: btnUrl ? { label: fill(t.button_label || "Track your request", vars), url: btnUrl } : null,
    secondaryLink: t.key === "status_resolved" && vars.track_url ? { label: "View the full conversation", url: vars.track_url } : null,
    notice: c.confidential ? "This message concerns a confidential matter. It deliberately contains no details. Please do not share it or the link." : null,
    privacyUrl: c.branding.privacyUrl,
    replyHint: !c.confidential && !["escalation_internal", "committee_notice", "rejected_unknown_sender"].includes(t.key),
    dontForward: !!vars.track_url && t.key !== "escalation_internal",
  };
  const { html, text } = renderEmail(input);
  return { subject, html, text };
}
