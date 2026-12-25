import { headers } from "next/headers";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

const FEATURES: Product["features"] = [
  { label: "Students", read: "students:read" },
  { label: "Classes", read: "classes:read" },
  { label: "Attendance", read: "attendance:read" },
  { label: "Results", read: "results:read" },
  { label: "Fees", read: "fees:read" },
];
const TEMPLATES: Product["templates"] = [
  { name: "Read all", about: "Read on every feature", scopes: ["students:read", "classes:read", "attendance:read", "results:read", "fees:read"] },
  { name: "Attendance report", about: "Students, classes and attendance read", scopes: ["students:read", "classes:read", "attendance:read"] },
  { name: "Fee status", about: "Students and fees read", scopes: ["students:read", "fees:read"] },
];
const ENDPOINTS: Product["endpoints"] = [
  { method: "GET", path: "/students", scope: "students:read" },
  { method: "GET", path: "/students/{id}", scope: "students:read" },
  { method: "GET", path: "/classes", scope: "classes:read" },
  { method: "GET", path: "/attendance", scope: "attendance:read" },
  { method: "GET", path: "/results", scope: "results:read" },
  { method: "GET", path: "/fees", scope: "fees:read" },
];
const EVENTS: Product["events"] = [
  { code: "student.admitted", note: "A student is added" },
  { code: "attendance.marked", note: "Attendance, daily summary at 8 pm" },
  { code: "result.published", note: "Results are released" },
  { code: "fee.paid", note: "A fee is paid" },
];

// Settings, Developer: API tokens for an ERP, BI or government-reporting tool to read CampusTwin, the request log, and signed
// webhooks that tell another system when a student is admitted, attendance is marked, results are released or a fee is paid.
export default async function DeveloperPage() {
  const denied = await guardTab("/dashboard/settings/developer");
  if (denied) return denied;
  const s = (await getSession())!;
  if (!(s.isHead || s.erpCoordinator)) return <><SettingsHead title="API and webhooks" /><None>Only the head of the institution or the IT coordinator can manage API tokens and webhooks.</None></>;
  const host = (await headers()).get("host") ?? "campustwin.org";
  const supabase = await createClient();
  const { data: lists, error } = await supabase.rpc("ct_api_console" as never);
  const data = { keys: [], requests: [], hooks: [], deliveries: [], ...((lists ?? {}) as Partial<ConsoleData>) };
  // eslint-disable-next-line react-hooks/purity -- whether a token has run out is read as the page is drawn
  const now = Date.now();
  const product: Product = {
    name: "CampusTwin", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: `${/^localhost/.test(host) ? "http" : "https"}://${host}`, rate: { editable: true, default: 120 }, sweep: false,
    links: process.env.CT_SAML_SSO === "1" && s.school.higherEd ? [{ href: "/dashboard/settings/developer/sso", label: "Single sign-on" }] : [],
  };
  return (
    <>
      <SettingsHead title="API and webhooks" />
      {error ? <None>API tokens could not be loaded.</None> : <DeveloperConsole product={product} data={data} now={now} />}
    </>
  );
}
