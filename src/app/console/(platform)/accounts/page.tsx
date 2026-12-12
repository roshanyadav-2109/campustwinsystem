/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from "next/navigation";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerEmail } from "@/lib/owner";
import { ZoneHeader, SearchForm } from "@/components/console/table";
import { Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/console/ui";
import { ActForm } from "@/components/console/link-forms";
import { mergeAccounts, moveOrg, detachOrg, addProduct, renameAccount, setAccountAdmins } from "@/app/console/link-actions";

export const metadata = { title: "Accounts" };

type Account = { id: string; name: string; status: string; created_at: string };
type Org = { id: string; name: string; kind: string; status: string; account_id: string };
type Sub = { account_id: string; org_id: string; product_code: string; status: string };
type Setting = { account_id: string; link_key: string; enabled: boolean; updated_by_email: string | null };

const PRODUCT: Record<string, string> = { campustwin: "CampusTwin", hr: "HR", finance: "Finance", desk: "Desk", alumni: "Alumni", placement: "Placement", ops: "Operations", learn: "Learn" };
const LIVE = new Set(["trial", "active", "past_due"]);

// Institution accounts: one per customer, each holding the organisations of the products it uses (0560).
// The Eternity team merges accounts, moves or splits an organisation, and adds a product to an account here.
export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  if (!(await getOwnerEmail())) redirect("/console");
  const q = ((await searchParams).q ?? "").trim().toLowerCase();
  const core = (createAdminClient() as any).schema("core");
  const [a, o, s, l, d, ad] = await Promise.all([
    core.from("institution_account").select("id, name, status, created_at").order("name").limit(1000),
    core.from("organisation").select("id, name, kind, status, account_id").order("name").limit(3000),
    core.from("account_subscription").select("account_id, org_id, product_code, status").limit(6000),
    core.from("link_setting").select("account_id, link_key, enabled, updated_by_email").limit(6000),
    core.from("link_def").select("key, name"),
    core.rpc("account_admins_list"),
  ]);
  const admins = new Map(((ad.data ?? []) as { account_id: string; main_email: string | null; co_admin_emails: string[] | null }[]).map((x) => [x.account_id, x]));
  const accounts = (a.data ?? []) as Account[];
  const orgs = (o.data ?? []) as Org[];
  const subs = (s.data ?? []) as Sub[];
  const settings = (l.data ?? []) as Setting[];
  const linkName = new Map(((d.data ?? []) as { key: string; name: string }[]).map((x) => [x.key, x.name]));
  const orgsOf = new Map<string, Org[]>();
  orgs.forEach((x) => orgsOf.set(x.account_id, [...(orgsOf.get(x.account_id) ?? []), x]));
  const subsOf = new Map<string, Sub[]>();
  subs.forEach((x) => subsOf.set(x.org_id, [...(subsOf.get(x.org_id) ?? []), x]));

  const shown = accounts.filter((x) => !q || x.name.toLowerCase().includes(q) || (orgsOf.get(x.id) ?? []).some((g) => g.name.toLowerCase().includes(q))).slice(0, 60);
  const multi = accounts.filter((x) => (orgsOf.get(x.id) ?? []).length > 1).length;

  return (
    <div>
      <ZoneHeader title="Accounts" sub={`${accounts.length} institution accounts, ${multi} with more than one organisation. Products work alone; links need both products in one account.`} />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <SearchForm action="/console/accounts" defaultValue={q} placeholder="Search accounts or organisations" />
          {shown.map((acc) => {
            const list = orgsOf.get(acc.id) ?? [];
            const links = settings.filter((x) => x.account_id === acc.id);
            const products = [...new Set(list.flatMap((g) => (subsOf.get(g.id) ?? []).filter((x) => LIVE.has(x.status)).map((x) => x.product_code)))];
            return (
              <Section key={acc.id} title={acc.name} desc={`${products.map((p) => PRODUCT[p] ?? p).join(", ") || "No live products"}${acc.status !== "active" ? ` · ${acc.status}` : ""}`} flush
                right={<span className="flex items-center gap-4">
                  {products.length > 0 && <Link href={`/console/accounts/overview?id=${acc.id}`} className="text-[13px] font-medium text-[#0b57d0] hover:underline">Overview</Link>}
                  {acc.status === "active" && <Link href={`/console/closures/new?account=${acc.id}`} className="text-[13px] font-medium text-cx-bad hover:underline">Close account</Link>}
                </span>}>
                <ul className="divide-y divide-cx-line">
                  {list.map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium text-cx-text">{g.name}</span>
                        <span className="block text-[12px] text-cx-muted">
                          {g.kind}{g.status !== "active" ? ` · ${g.status}` : ""} · {(subsOf.get(g.id) ?? []).map((x) => `${PRODUCT[x.product_code] ?? x.product_code} (${x.status})`).join(", ") || "no subscription"}
                        </span>
                      </span>
                      {list.length > 1 && (
                        <ActForm action={detachOrg} submit="Split out" btn={btnGhost} className="flex items-center gap-2">
                          <input type="hidden" name="org" value={g.id} />
                        </ActForm>
                      )}
                    </li>
                  ))}
                </ul>
                {links.length > 0 && (
                  <p className="border-t border-cx-line px-5 py-2.5 text-[12.5px] text-cx-muted">
                    Links: {links.map((x) => `${linkName.get(x.link_key) ?? x.link_key} ${x.enabled ? "on" : "off"}`).join(", ")}
                  </p>
                )}
                <div className="border-t border-cx-line px-5 py-3">
                  <ActForm action={renameAccount} submit="Rename" btn={btnGhost}>
                    <input type="hidden" name="account" value={acc.id} />
                    <div className="min-w-[220px] flex-1">
                      <label className={labelCls} htmlFor={`n-${acc.id}`}>Account name <span aria-hidden="true">*</span></label>
                      <input id={`n-${acc.id}`} name="name" required maxLength={200} defaultValue={acc.name} className={inputCls} />
                    </div>
                  </ActForm>
                </div>
                <div className="border-t border-cx-line px-5 py-3">
                  <ActForm action={setAccountAdmins} submit="Save admins" btn={btnGhost}>
                    <input type="hidden" name="account" value={acc.id} />
                    <div className="min-w-[220px] flex-1">
                      <label className={labelCls} htmlFor={`ma-${acc.id}`}>Main admin email <span aria-hidden="true">*</span></label>
                      <input id={`ma-${acc.id}`} name="main" type="email" required defaultValue={admins.get(acc.id)?.main_email ?? ""} className={inputCls} />
                    </div>
                    <div className="min-w-[220px] flex-1">
                      <label className={labelCls} htmlFor={`mb-${acc.id}`}>Co-admin emails (one per line)</label>
                      <textarea id={`mb-${acc.id}`} name="co" rows={2} defaultValue={(admins.get(acc.id)?.co_admin_emails ?? []).join("\n")} className={inputCls} />
                    </div>
                  </ActForm>
                </div>
                <div className="border-t border-cx-line px-5 py-3">
                  <ActForm action={addProduct} submit="Add product" btn={btnGhost}>
                    <input type="hidden" name="account" value={acc.id} />
                    <div>
                      <label className={labelCls} htmlFor={`p-${acc.id}`}>Product</label>
                      <select id={`p-${acc.id}`} name="product" className={inputCls} defaultValue="">
                        <option value="" disabled>Choose</option>
                        {["hr", "finance", "desk", "alumni", "placement"].filter((p) => !products.includes(p)).map((p) => <option key={p} value={p}>{PRODUCT[p]}</option>)}
                      </select>
                    </div>
                    <div className="min-w-[220px] flex-1">
                      <label className={labelCls} htmlFor={`o-${acc.id}`}>Owner (a login already in this account)</label>
                      <input id={`o-${acc.id}`} name="owner" type="email" placeholder="name@institution.edu" className={inputCls} />
                    </div>
                  </ActForm>
                </div>
              </Section>
            );
          })}
          {shown.length === 0 && <p className="text-[13.5px] text-cx-muted">No account matches.</p>}
        </div>

        <div className="space-y-4">
          <Section title="Merge two accounts" desc="The kept account takes every organisation, pending link event and link choice of the other (its own choices win). Recorded in the audit log.">
            <ActForm action={mergeAccounts} submit="Merge" btn={btnPrimary} className="space-y-3">
              <div>
                <label className={labelCls} htmlFor="m-keep">Keep</label>
                <select required id="m-keep" name="keep" className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="m-drop">Merge into it</label>
                <select id="m-drop" name="drop" className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </div>
            </ActForm>
          </Section>
          <Section title="Move an organisation" desc="Attach one product's organisation to another account (for example an HR organisation signed up separately). An emptied account is removed.">
            <ActForm action={moveOrg} submit="Move" btn={btnPrimary} className="space-y-3">
              <div>
                <label className={labelCls} htmlFor="mv-org">Organisation</label>
                <select required id="mv-org" name="org" className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {orgs.map((x) => <option key={x.id} value={x.id}>{x.name} ({(subsOf.get(x.id) ?? []).map((y) => PRODUCT[y.product_code] ?? y.product_code).join(", ") || x.kind})</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="mv-acc">Into account</label>
                <select id="mv-acc" name="account" className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </div>
            </ActForm>
          </Section>
          <Section title="How accounts work">
            <ul className="space-y-2 text-[13px] leading-5 text-cx-text-2">
              <li>Each product keeps its own organisation and works alone.</li>
              <li>A link runs only when both products are live in the same account and the institution switches it on in Settings, Linked products.</li>
              <li>Operations comes with CampusTwin. CampusTwin institutions are added from New institution.</li>
              <li>Adding a product runs that product&apos;s own sign-up with the given owner, then puts it in the account.</li>
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
