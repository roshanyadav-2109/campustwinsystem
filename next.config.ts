import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Local development only: a phone on the same Wi-Fi opens the site at snm.<laptop-ip>.nip.io:3000 (owner, 6 Dec)
  allowedDevOrigins: ["*.nip.io"],
  // No floating Next.js badge on screen while developing (owner, 7 Dec: it showed on the iPhone app).
  devIndicators: false,
  // Pin the workspace root (a parent lockfile exists at C:\Users\singh).
  turbopack: {
    root: path.resolve(__dirname),
  },
  // Keep pages someone has just visited in the browser for 30 s, so going back
  // to them is instant. Saving anything refreshes them straight away.
  experimental: {
    staleTimes: { dynamic: 30 },
  },
  // Browser security headers on every response: the portal can't be framed by
  // another site (click-jacking), the browser doesn't guess file types, the
  // address of a page isn't leaked to other sites, the connection stays https,
  // and the camera and microphone are off (location stays available to the
  // site itself for bus tracking).
  async headers() {
    // Homework files may be shown inside our own preview window (same site only); every other page can't be framed at all.
    return [{
      source: "/((?!api/files/).*)",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      ],
    }, {
      source: "/api/files/:path*",
      headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
      ],
    }, {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Android Chrome then says which phone it is (e.g. SM-S911B) for "My devices"; other browsers ignore it
        { key: "Accept-CH", value: "Sec-CH-UA-Model" },
        { key: "Strict-Transport-Security", value: "max-age=63072000" },
        // the microphone only in the demo build, where Twin Agent takes a request by voice
        { key: "Permissions-Policy", value: `camera=(), microphone=${process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? "(self)" : "()"}, geolocation=(self)` },
      ],
    }, {
      // the voice call (1175) goes on from page to page, so signed-in pages may ask for the microphone; the browser still asks the person
      source: "/dashboard/:path*",
      headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(self)" }],
    }];
  },
  // Every page lives under /dashboard/<tab>. Old addresses (bookmarks, links
  // already shared) forward there with their filters kept.
  async redirects() {
    const tabs = [
      "allotments", "announcements", "attendance", "calendar", "feedback", "leave", "manage", "marks",
      "progress", "promotion", "reports", "schedule", "search", "students", "transport",
    ];
    // Pages moved by the restructure (Nov 2026): setup lives in Settings.
    // Query strings carry over to the new address on their own.
    const moved = [
      { source: "/dashboard/manage", destination: "/dashboard/settings", permanent: false },
      { source: "/dashboard/manage/students", destination: "/dashboard/students/manage", permanent: false },
      { source: "/dashboard/manage/:section(classes|teachers|exams|access)", destination: "/dashboard/settings/:section", permanent: false },
      { source: "/dashboard/transport/setup", destination: "/dashboard/settings/transport", permanent: false },
      { source: "/dashboard/admin", destination: "/dashboard/settings/admin", permanent: false },
      { source: "/dashboard/fees", has: [{ type: "query" as const, key: "view", value: "setup" }], destination: "/dashboard/settings/fees", permanent: false },
    ];
    return [
      ...moved,
      ...tabs.flatMap((t) => [
        { source: `/${t}`, destination: `/dashboard/${t}`, permanent: false },
        { source: `/${t}/:rest*`, destination: `/dashboard/${t}/:rest*`, permanent: false },
      ]),
    ];
  },
};

export default nextConfig;
