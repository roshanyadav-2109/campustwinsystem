// A small in-memory cache for one Worker copy (or one server process), for data that is the same for every
// visitor and changes rarely (branding, a school's reference lists). The deployed adapter keeps no cache across
// requests (unstable_cache misses every time there), so without this the same rows are read and parsed on every
// page. Entries live for `ttlMs`; `clear()` drops them in this copy at once (other copies follow within ttlMs).
export function isolateCache<A extends string | number, T>(ttlMs: number, load: (arg: A) => Promise<T>, max = 200) {
  const map = new Map<A, { at: number; value: Promise<T> }>();
  const get = (arg: A): Promise<T> => {
    const now = Date.now();
    const hit = map.get(arg);
    if (hit && now - hit.at < ttlMs) return hit.value;
    const value = load(arg);
    map.set(arg, { at: now, value });
    // a failed read is not kept
    value.catch(() => { if (map.get(arg)?.value === value) map.delete(arg); });
    if (map.size > max) map.delete(map.keys().next().value as A);
    return value;
  };
  return Object.assign(get, { clear: () => map.clear() });
}
