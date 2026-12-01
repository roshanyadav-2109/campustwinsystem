// The Meritto push endpoint's logic, kept apart from the route so it can be tested without a server.
// One database call stores the payload and processes it set-based; the institution comes from the token only.
export const MAX_BODY = 65536;
export type Rpc = (token: string, headers: Record<string, string>, body: unknown) => Promise<{ data: unknown; error: { message: string } | null }>;
export type MerittoReply = { status: number; body: Record<string, unknown> };
const err = (status: number, message: string): MerittoReply => ({ status, body: { status: "error", message } });

export async function handleMeritto(token: string, headers: Record<string, string>, contentLength: number, readText: () => Promise<string>, rpc: Rpc): Promise<MerittoReply> {
  if (!/^mt_[a-f0-9]{20,64}$/.test(token)) return err(401, "Not authorised.");
  if (contentLength > MAX_BODY) return err(413, "Payload too large.");
  let text: string;
  try { text = await readText(); } catch { return err(400, "Could not read the body."); }
  if (text.length > MAX_BODY) return err(413, "Payload too large.");
  let json: unknown;
  try { json = JSON.parse(text); } catch { return err(400, "The body is not valid JSON."); }
  if (json === null || typeof json !== "object") return err(400, "Send a JSON object.");
  const { data, error } = await rpc(token, headers, json);
  // a database error gives 500 so Meritto retries; nothing about the error is revealed
  if (error || !data || typeof data !== "object") return err(500, "Try again later.");
  const r = data as { code?: string; imported?: number; updated?: number; ignored?: number; rejected?: number };
  if (r.code === "unauthorized") return err(401, "Not authorised.");
  if (r.code === "bad_request") return err(400, "Send a JSON object.");
  return { status: 200, body: { status: "success", imported: r.imported ?? 0, updated: r.updated ?? 0, ignored: r.ignored ?? 0, rejected: r.rejected ?? 0 } };
}
