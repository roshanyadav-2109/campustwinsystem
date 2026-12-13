# Console team and roles (owner decision, 13 Dec 2026)

Our own company console (console.campustwin.org), not institutions. Built in migration 1001 + the console Team pages.

## How others do it (brief)

| | Roles | Invites | Leaver | Audit |
|---|---|---|---|---|
| Zoho One admin | Fixed roles (Super Admin, Admin, User) plus per-app roles. Users are usually grouped into departments | Email invite, then the person accepts into the org. Allowed domains are verified | Deactivate first. Data stays and is handed to another user, app by app | Admin activity log per app, with an org-level directory log |
| Freshworks (Freshdesk) | Account Admin, Admin, Supervisor, Agent and custom roles. Each agent has a ticket scope: global, group or restricted (own tickets) | Agent invited by email, who activates by setting up a login | Agent is deactivated or deleted. Tickets go back to unassigned, or are given to a chosen agent | Audit log of admin and agent changes, which can be exported |
| HubSpot | Super Admin, plus permission sets per area (Sales, Service, Marketing). Ownership is per record | Email invite, then accept | Hand records over first, then deactivate (no sign-in, but history and ownership labels are kept). Removing them is a separate step. Only Super Admins can do either, not HubSpot support ([source](https://knowledge.hubspot.com/user-management/remove-hubspot-users)) | Account audit log of logins and setting changes, by user |
| Salesforce | Profiles plus permission sets, a role hierarchy that decides record visibility, and sharing rules | Admins create the user. The person gets an activation email | Freeze the account at once, then deactivate. Records are moved with the mass transfer tool | Setup audit trail (180 days) and login history |
| Google Workspace admin | Prebuilt admin roles (Super, User management, Help desk, Groups, Services) and custom roles. A role can be limited to an organisational unit | User is created in the directory and signs in with Google | Suspend (stops sign-in and ends sessions). Then on delete, Drive data is moved to another user | Admin log plus login log, searchable by actor, event and IP |

Only the HubSpot row was checked on the web this session. The other rows come from earlier knowledge.

## What we took (not the layout)
- **Fixed roles and a clear matrix.** We have 8 fixed roles with no custom-role builder. The permission matrix lives in the database (`console.role_perm`), and both the screens and the checks read that one list.
- **Scope on the role.** This follows Freshdesk ticket scope and Google OU scope. CSM and Onboarding only see the institutions assigned to them. Sales and CSM only see their own leads.
- **Invite, then accept with the same email.** This follows Zoho and Freshdesk. An invite expires after 7 days. The person signs in with Google using exactly that email, then presses Accept. There is a list of allowed company domains, which the owner sets (it is empty for now: we warn but still allow invites).
- **Leaver = hand over first, then lose access at once.** This combines the HubSpot hand-over, Salesforce freeze and Google suspend. "Remove access" cannot finish until someone is chosen to take over the leads, quotes and assigned institutions. The person's sign-ins are ended. Their history and name stay on the records.
- **Owners are protected.** This follows Google's super-admin rule. At least one active Owner must always remain. An Admin cannot change or remove Owners. The owners' existing personal accounts stay as break-glass Owners and are labelled that way.
- **2-step for everyone.** Like Salesforce and Google's enforced 2SV, every console member must complete our own second step (an authenticator app) even after signing in with Google.
- **One searchable activity log** (like Google's admin log). It records who did what, to what, when, and from which IP and device. Only Owner and Admin can see it.
