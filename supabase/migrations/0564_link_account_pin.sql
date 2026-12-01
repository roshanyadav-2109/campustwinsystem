-- 0564 Product linking: remember which account an organisation was put in.
--
-- Demo rebuilds (hr/fin/desk/alum/plc *_demo_rebuild) delete their organisation with triggers off and insert it again
-- with the same id. Without a memory the organisation would come back in a fresh account every night and lose its
-- grouping (and its link switches). core.account_pin keeps (org -> account) for every organisation that was moved,
-- merged or grouped; a re-inserted organisation goes back to its pinned account. The column is `org` (not org_id) so
-- the demo wipes, which clear every core table with an org_id column, leave it alone.

begin;

create table if not exists core.account_pin (
  org        uuid primary key,
  account_id uuid not null references core.institution_account(id) on delete cascade,
  pinned_at  timestamptz not null default now(),
  pinned_by  text
);
create index if not exists account_pin_account on core.account_pin (account_id);
alter table core.account_pin enable row level security;
revoke all on core.account_pin from public, anon, authenticated;
grant select on core.account_pin to service_role;

-- every organisation already sharing an account with another is pinned there
insert into core.account_pin (org, account_id, pinned_by)
select o.id, o.account_id, 'backfill' from core.organisation o
where (select count(*) from core.organisation x where x.account_id = o.account_id) > 1
on conflict (org) do nothing;

create or replace function core.organisation_account_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is null then
    select p.account_id into new.account_id from core.account_pin p
      join core.institution_account a on a.id = p.account_id where p.org = new.id;
  end if;
  if new.account_id is null and new.parent_id is not null then
    select o.account_id into new.account_id from core.organisation o where o.id = new.parent_id;
  end if;
  if new.account_id is null then
    insert into core.institution_account (name) values (left(new.name, 200)) returning id into new.account_id;
  end if;
  return new;
end $$;

-- Moving records the pin; detaching or merging keeps pins pointing at a live account.
create or replace function core.organisation_account_pin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is distinct from old.account_id then
    insert into core.account_pin (org, account_id, pinned_by) values (new.id, new.account_id, 'move')
    on conflict (org) do update set account_id = excluded.account_id, pinned_at = now(), pinned_by = 'move';
  end if;
  return null;
end $$;
drop trigger if exists organisation_account_pin on core.organisation;
create trigger organisation_account_pin after update of account_id on core.organisation
  for each row execute function core.organisation_account_pin();

-- an organisation deleted for real (triggers on) forgets its pin
create or replace function core.organisation_pin_forget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from core.account_pin where org = old.id;
  return null;
end $$;
drop trigger if exists organisation_pin_forget on core.organisation;
create trigger organisation_pin_forget after delete on core.organisation
  for each row execute function core.organisation_pin_forget();

-- housekeeping must not remove an account that a pinned (temporarily deleted) organisation will return to:
-- it only removes empty accounts that nothing is pinned to.
create or replace function core.link_housekeeping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_events int; v_accounts int;
begin
  delete from core.link_event where id in (
    select id from core.link_event
     where (status in ('done', 'skipped') and created_at < now() - interval '30 days')
        or (status = 'dead' and created_at < now() - interval '120 days')
     limit 20000);
  get diagnostics v_events = row_count;
  delete from core.account_pin p where not exists (select 1 from core.organisation o where o.id = p.org)
    and p.pinned_at < now() - interval '3 days';
  delete from core.institution_account a
   where a.created_at < now() - interval '1 hour'
     and not exists (select 1 from core.organisation o where o.account_id = a.id)
     and not exists (select 1 from core.account_pin p where p.account_id = a.id);
  get diagnostics v_accounts = row_count;
  return jsonb_build_object('events', v_events, 'accounts', v_accounts);
end $$;

revoke all on function core.organisation_account_pin(), core.organisation_pin_forget(), core.link_housekeeping() from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';
