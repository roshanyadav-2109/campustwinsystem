import type { MetadataRoute } from "next";
import { INDEXABLE_EXACT, INDEXABLE_PREFIXES } from "@/lib/indexing";

// Crawlers may read the product page and the careers pages; everything else is closed.
// (The longest matching rule wins, so "/$" opens only the root.)
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: [...INDEXABLE_EXACT.map((p) => (p === "/" ? "/$" : p)), ...INDEXABLE_PREFIXES], disallow: "/" }],
  };
}
