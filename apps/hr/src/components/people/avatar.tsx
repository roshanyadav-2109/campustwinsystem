// A person's photo (served by /employees/<id>/photo after a check of who is asking) or their initials.
export function Avatar({ id, name, has, size = 32 }: { id: number; name: string; has: boolean; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const box = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) };
  return has ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/employees/${id}/photo`} alt="" width={size} height={size} loading="lazy" style={box} className="shrink-0 rounded-full border border-cx-line bg-cx-raised object-cover" />
  ) : (
    <span aria-hidden style={box} className="inline-flex shrink-0 items-center justify-center rounded-full border border-cx-line bg-cx-raised font-medium text-cx-muted">{initials || "?"}</span>
  );
}
