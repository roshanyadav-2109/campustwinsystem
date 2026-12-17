import { STAGE_NAME } from "@/lib/leads";

// The filter of a bulk message, from the query string (the count) or the form (the send). Same shape as adm.audience_count (1047).
type Get = (k: string) => string;
export function audienceFilter(get: Get, stages: string[]): Record<string, unknown> {
  const f: Record<string, unknown> = { stage: stages.filter((s) => STAGE_NAME[s]) };
  const id = (k: string) => { const v = get(k).trim(); return /^\d{1,18}$/.test(v) ? v : ""; };
  const date = (k: string) => { const v = get(k).trim(); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; };
  const owner = get("owner_id").trim();
  const temp = get("temperature").trim();
  const score = get("min_score").trim();
  Object.assign(f, {
    programme_id: id("programme_id"), source_id: id("source_id"), temperature: ["hot", "warm", "cold"].includes(temp) ? temp : "",
    owner_id: /^[0-9a-f-]{36}$/i.test(owner) ? owner : "", city: get("city").trim().slice(0, 80), min_score: /^\d{1,3}$/.test(score) ? score : "",
    created_from: date("created_from"), created_to: date("created_to"),
  });
  return f;
}
