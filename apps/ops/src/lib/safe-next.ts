// Only paths on this site, never another website or the sign-in page itself.
export function safeNext(next: string | null | undefined): string {
  const n = next ?? "";
  if (!n.startsWith("/") || n.startsWith("//") || n.startsWith("/\\")) return "/home";
  try {
    const u = new URL(n, "https://ops.invalid");
    if (u.origin !== "https://ops.invalid") return "/home";
    const p = u.pathname;
    if (p.startsWith("/login") || p.startsWith("/verify-2step") || p.startsWith("/setup-2step") || p.startsWith("/auth")) return "/home";
    return p + u.search;
  } catch {
    return "/home";
  }
}
