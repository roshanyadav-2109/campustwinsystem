import type { MetadataRoute } from "next";

// Operations is for signed-in campus staff only: nothing is open to crawlers.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
