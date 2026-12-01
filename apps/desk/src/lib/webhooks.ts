export { loose, type Loose } from "@/lib/loose";

export const when = (ts: string | null) =>
  ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Never";
