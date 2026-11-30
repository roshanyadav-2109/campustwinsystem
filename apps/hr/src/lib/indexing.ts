// What search engines may index. Customer pages (people, pay, sign-in, setup, print views) never are.
// Only the product page at the root and each organisation's public careers pages opt in; the rest of
// the site carries `noindex` (root layout) and is closed in robots.txt.
export const INDEXABLE_EXACT = ["/"] as const;
export const INDEXABLE_PREFIXES = ["/careers/"] as const;

export function isIndexable(path: string): boolean {
  return (INDEXABLE_EXACT as readonly string[]).includes(path) || INDEXABLE_PREFIXES.some((p) => path.startsWith(p));
}
