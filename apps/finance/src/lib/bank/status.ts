export const STATUS: Record<string, [string, "ok" | "warn" | "bad" | "off"]> = {
  draft: ["Draft", "off"], submitted: ["Waiting for approval", "warn"], approved: ["Approved", "ok"], exported: ["File downloaded", "ok"],
  settled: ["Recorded in books", "ok"], rejected: ["Turned down", "bad"], cancelled: ["Cancelled", "off"],
};
