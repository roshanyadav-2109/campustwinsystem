// Public Supabase connection details.
//
// The project URL and the anon key are browser-safe by design — they are shipped
// to every visitor, and Row Level Security, not secrecy, is the boundary. They are
// baked in as defaults so a fresh clone or a fresh deployment connects to the same
// backend with nothing configured; set the env vars to point a deployment at a
// different Supabase project.
//
// The service-role key is a different matter entirely: server-only, never here.

// Since 2026-12-06 the database is Eternity's own Supabase (Hostinger, deploy/eternity-db), reached at this address. The cloud
// project it moved from (uiakimzaixtfcklqlwqz.supabase.co) is read-only and will be deleted: never fall back to it. The
// address's first label stays "uiakimzaixtfcklqlwqz" on purpose: the sign-in cookie's name comes from it.
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://uiakimzaixtfcklqlwqz.campustwin.org";

export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVpYWtpbXphaXh0ZmNrbHFsd3F6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0MzgwOTksImV4cCI6MjExMTAxNDA5OX0.Kl_0PomRuVoe-Wr31kQPNMATqdGF82kbZtEtAlUwumg";
