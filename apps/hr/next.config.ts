import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // This app has its own lockfile; pin the root so Next does not pick the
  // CampusTwin one above it.
  turbopack: { root: path.resolve(__dirname) },
  async headers() {
    // The embeddable application form (for the school's own website) is the one page meant to be framed.
    return [{
      source: "/((?!careers/[^/]+/embed/).*)",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Strict-Transport-Security", value: "max-age=63072000" },
        // the microphone only in the demo build, where Twin Agent takes a request by voice
        { key: "Permissions-Policy", value: `camera=(), microphone=${process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? "(self)" : "()"}, geolocation=()` },
      ],
    }];
  },
};

export default nextConfig;
