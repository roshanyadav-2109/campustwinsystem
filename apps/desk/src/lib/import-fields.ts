import type { Field } from "./columns";

// What the two Desk imports understand; every other column of a file is kept under its own heading.
export const TICKET_FIELDS: Field[] = [
  { key: "subject", label: "Subject", required: true, aliases: ["title", "summary", "issue"] },
  { key: "description", label: "Description", aliases: ["details", "body", "text"] },
  { key: "kind", label: "Kind" },
  { key: "priority", label: "Priority" },
  { key: "status", label: "Status", aliases: ["state"] },
  { key: "type", label: "Type", aliases: ["type name", "request type"] },
  { key: "category", label: "Category", aliases: ["category name"] },
  { key: "requester_name", label: "Requester name", aliases: ["name", "from", "requester"] },
  { key: "requester_email", label: "Requester email", aliases: ["email"] },
  { key: "requester_phone", label: "Requester phone", aliases: ["phone", "mobile"] },
  { key: "source_ref", label: "Old request number", aliases: ["id", "ticket id", "ticket no", "reference", "number"] },
  { key: "created_at", label: "Raised on", aliases: ["created", "date"] },
  { key: "resolved_at", label: "Resolved on", aliases: ["closed at", "resolved"] },
];

export const CERT_FIELDS: Field[] = [
  { key: "admission_no", label: "Admission number", required: true, aliases: ["admission", "admission no", "registration number", "reg no", "university reg no", "roll no", "enrollment no"] },
  { key: "kind", label: "Kind", required: true, aliases: ["certificate", "certificate type", "type"] },
  { key: "number", label: "Certificate number", aliases: ["number", "certificate no", "serial number", "serial no", "sl no of certificate", "tc no"] },
  { key: "issued_on", label: "Date of issue", required: true, aliases: ["date", "issued on", "issue date"] },
];
