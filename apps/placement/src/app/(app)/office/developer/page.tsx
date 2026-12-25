import { headers } from "next/headers";
import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "Developer" };
export const dynamic = "force-dynamic";
type Ref = { id: number; job_id: number | null; note: string | null; status: string; alumnus_ref: { name?: string; batch_year?: number; company?: string }; created_at: string };

const FEATURES: Product["features"] = [
  {label: "Students", read: "students:read"},
  {label: "Companies", read: "companies:read"},
  {label: "Drives", read: "drives:read"},
  {label: "Applications", read: "applications:read"},
  {label: "Offers", read: "offers:read"},
  {label: "Reports", read: "reports:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["students:read","companies:read","drives:read","applications:read","offers:read","reports:read"]},
  {name: "Reporting", about: "Reports and offers read", scopes: ["reports:read","offers:read"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "placement.campustwin.org";
  return `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
}

// API tokens, request log and webhooks for the institution's own software. The database says who may read it.
export default async function Developer() {
  const ctx = await requireConfig();
  const [{ data: lists, error }, { data: refs }] = await Promise.all([
    loose(ctx.db).rpc("api_console", { p_org: ctx.org.id }),
    loose(ctx.db).from("referral").select("id, job_id, note, status, alumnus_ref, created_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(25),
  ]);
  const data = { keys: [], requests: [], hooks: [], deliveries: [], ...((lists ?? {}) as Partial<ConsoleData>) };
  // eslint-disable-next-line react-hooks/purity -- whether a token has run out is read as the page is drawn
  const now = Date.now();
  const product: Product = {
    name: "Placement", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: true, default: 300 }, sweep: true,
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Developer" />
      {error ? <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p> : <DeveloperConsole product={product} data={data} now={now} />}
      <Section title="Alumni referrals received" flush>
        {((refs ?? []) as Ref[]).length ? (
          <Table head={[{ label: "Alumnus" }, { label: "Job" }, { label: "Note" }, { label: "When" }]}>
            {((refs ?? []) as Ref[]).map((r) => <tr key={r.id}><td className={td}>{[r.alumnus_ref?.name, r.alumnus_ref?.batch_year, r.alumnus_ref?.company].filter(Boolean).join(", ")}</td>
              <td className={td}>{r.job_id ?? ""}</td><td className={td}>{r.note ?? ""}</td><td className={td}>{fmtWhen(r.created_at)}</td></tr>)}
          </Table>
        ) : <Empty>None yet.</Empty>}
      </Section>
    </div>
  );
}
