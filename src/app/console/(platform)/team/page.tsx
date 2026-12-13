import Link from "@/components/ui/hover-link";
import { can, requirePerm } from "@/lib/support";
import { team, assignTargets, when, type Member } from "@/lib/console-team";
import { roleNames } from "@/lib/console-roles";
import { cancelInvite } from "@/app/console/team-actions";
import { ZoneHeader, ConsoleTable, type Col } from "@/components/console/table";
import { Section, Dot, btnGhost } from "@/components/console/ui";
import { InviteForm } from "@/components/console/team-forms";

export const metadata = { title: "Team" };

// The console team (1001): who is on it, with which roles, open invites, and inviting someone. Owner and Admin.
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ removed?: string; leads?: string; inst?: string; sessions?: string }> }) {
  const u = await requirePerm("team.view");
  const sp = await searchParams;
  const [t, targets] = await Promise.all([team(u.email), assignTargets()]);
  const members = t.members ?? [];
  const active = members.filter((m) => m.status === "active");
  const removed = members.filter((m) => m.status === "removed");
  const invites = t.invites ?? [];
  const noDomains = (t.allowed_domains ?? []).length === 0;
  const manage = can(u, "team.manage");
  const gone = sp.removed ? members.find((m) => String(m.id) === sp.removed) : null;

  const cols: Col<Member>[] = [
    { key: "name", label: "Name", render: (m) => (
      <span className="block min-w-0">
        <Link href={`/console/team/${m.id}`} className="font-medium text-cx-link hover:underline">{m.name}</Link>{m.email === u.email && <span className="text-cx-muted"> (you)</span>}
        <span className="block text-[12px] text-cx-muted">{m.email}{m.break_glass ? " · break-glass owner account (personal email kept for emergencies)" : ""}</span>
      </span>
    ) },
    { key: "roles", label: "Roles", render: (m) => <span className="text-cx-text">{roleNames(m.roles)}</span> },
    { key: "assigned", label: "Institutions", align: "right", render: (m) => (m.assigned.length || "") },
    { key: "leads", label: "Open leads", align: "right", render: (m) => (m.open_leads || "") },
    { key: "limit", label: "Discount limit", align: "right", render: (m) => (m.discount_limit != null ? `${m.discount_limit}%` : "") },
    { key: "seen", label: "Last seen", render: (m) => (m.last_seen_at ? when(m.last_seen_at) : "Not yet") },
  ];

  return (
    <div className="space-y-4">
      <ZoneHeader title="Team" sub="Everyone who can sign in to this console, and what each may do. Every member signs in with Google or Microsoft and then an authenticator code." />

      {gone && (
        <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2">
          {gone.name}&apos;s access has ended. {sp.leads ?? 0} leads and {sp.inst ?? 0} institution assignments were handed over; {sp.sessions ?? 0} sign-ins were ended.
        </p>
      )}
      {noDomains && (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-cx-line bg-cx-card px-4 py-3 text-[13px] text-cx-text-2">
          <Dot tone="warn" />
          <span>No company email domain is set, so invites can go to any email. {can(u, "settings") ? <Link href="/console/team/settings" className="text-cx-link hover:underline">Set the company domain</Link> : "An Owner can set it in Team settings."} when it is ready.</span>
        </div>
      )}

      <Section title="Members" desc={`${active.length} active · ${t.owners ?? 0} ${t.owners === 1 ? "Owner" : "Owners"}`} flush>
        <ConsoleTable bare columns={cols} rows={active} rowKey={(m) => m.id} empty="Nobody yet" />
      </Section>

      {invites.length > 0 && (
        <Section title="Open invites" desc="They sign in at the console with that email and accept. Invites end after 7 days." flush>
          <ul className="divide-y divide-cx-line">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-cx-text">{i.name} <span className="font-normal text-cx-muted">{i.email}</span></span>
                  <span className="block text-[12px] text-cx-muted">{roleNames(i.roles)} · invited by {i.invited_by} · {i.expired ? "expired" : `open until ${when(i.expires_at)}`}</span>
                </span>
                {manage && (!i.roles.includes("owner") || t.can_owners) && (
                  <form action={cancelInvite}><input type="hidden" name="id" value={i.id} /><button className={btnGhost}>Cancel invite</button></form>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {manage && (
        <Section title="Invite someone">
          <InviteForm canOwners={!!t.can_owners} targets={targets} noDomains={noDomains} />
        </Section>
      )}

      {removed.length > 0 && (
        <Section title="Former members" desc="Their access has ended. Their name stays on what they did." flush>
          <ul className="divide-y divide-cx-line">
            {removed.map((m) => (
              <li key={m.id} className="px-5 py-2.5 text-[13px]">
                <Link href={`/console/team/${m.id}`} className="font-medium text-cx-link hover:underline">{m.name}</Link>
                <span className="text-cx-muted"> · {m.email} · removed {when(m.removed_at)}{m.removed_by ? ` by ${m.removed_by}` : ""}{m.handed_to ? ` · handed over to ${m.handed_to}` : ""}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
