// Alumni office roles (package A). The database is the judge (alum.has_role); this is only the wording.
// Alumni themselves (verified, pending, student) are not roles: they come from their own alumnus record.
export const ROLE_INFO: { code: string; label: string; what: string; scoped?: "chapters" | "batches" }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and who has access. Makes office admins. Cannot be removed." },
  { code: "office_admin", label: "Office admin", what: "Runs the alumni office: records, verification, events, chapters, news. Gives the other roles. No gateway secrets." },
  { code: "finance", label: "Finance", what: "Campaigns, donations, receipts and the payment gateway. Sees donor PAN." },
  { code: "chapter_admin", label: "Chapter admin", what: "Members, posts and events of the chapters chosen for them. No PAN, no contact details unless the alumnus allows it.", scoped: "chapters" },
  { code: "batch_admin", label: "Batch admin", what: "Verifies and messages the batch years or programmes chosen for them.", scoped: "batches" },
  { code: "moderator", label: "Moderator", what: "The moderation queue only: hide, restore, mute." },
  { code: "viewer", label: "Viewer", what: "Reads reports. Cannot change anything." },
];
export const ROLE_NAME: Record<string, string> = { ...Object.fromEntries(ROLE_INFO.map((r) => [r.code, r.label])), legacy_editor: "Alumni office (old editor)" };
export const roleLabel = (code: string) => ROLE_NAME[code] ?? code;
export const ORG_KINDS: [string, string][] = [["school", "School"], ["college", "College"], ["university", "University"], ["trust", "Trust or society"], ["business", "Business"], ["other", "Other"]];
