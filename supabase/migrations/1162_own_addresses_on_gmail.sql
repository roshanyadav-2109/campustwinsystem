-- 1162 Schools without their own domain (owner, 28 Dec 2026: "some schools don't have custom domain emails, they operate on gmail").
-- The institution's list (core.official_domain, 0988) may now also hold a complete address, such as school@gmail.com. It matches that one
-- address only: a whole public domain (gmail.com) is still refused, as anybody could then pass as the institution's own.
-- Everything that reads the list (office roles, main admin, co-admins, exam cell, Desk's sender check, the set-up step) follows.
alter table core.official_domain drop constraint if exists official_domain_domain_check;
alter table core.official_domain drop constraint if exists official_domain_domain_check1;
alter table core.official_domain drop constraint if exists official_domain_shape;
alter table core.official_domain add constraint official_domain_shape check (
  domain = lower(domain) and char_length(domain) <= 200 and not desk._public_domain(domain)
  and domain ~ '^([a-z0-9._%+-]+@)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$');
comment on column core.official_domain.domain is 'A domain of the institution (college.edu), or one complete address (school@gmail.com) for those without their own domain (1162).';

create or replace function core._email_official(p_account uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  -- a public domain never counts, even if a bad row got into the list (0985)
  select exists (select 1 from core.official_domain d where d.account_id = p_account and not desk._public_domain(d.domain)
                    and d.domain in (lower(btrim(coalesce(p_email, ''))), lower(btrim(coalesce(substring(btrim(coalesce(p_email, '')) from '@([^@]+)$'), '')))))
$$;

create or replace function core._official_gate(p_account uuid, p_email text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_account is null then return null; end if;   -- service role, migrations, our console
  if not exists (select 1 from core.official_domain d where d.account_id = p_account) then
    return 'Your institution has not set its official email domains yet. Ask the main admin to add them first (Settings, Official email domains), then give this role.';
  end if;
  if core._email_official(p_account, p_email) then return null; end if;
  return 'Office work needs the institution''s own email (for example office@college.edu), not a personal email. If the institution uses this address, add it first in Settings, Official email domains.';
end $$;

create or replace function desk._official_email(p_org uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select core._email_official(core.account_of_org(p_org), p_email) and lower(btrim(coalesce(p_email, ''))) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
$$;

create or replace function core._official_domains_apply(p_account uuid, p_org uuid, p_domains text[], p_actor_user uuid, p_actor_email text, p_via text) returns text
language plpgsql security definer set search_path = '' as $$
declare x text; v text[] := '{}'; v_before jsonb; v_after jsonb;
begin
  if p_account is null then return 'Institution not found.'; end if;
  if cardinality(coalesce(p_domains, '{}')) > 50 then return 'Add at most 50.'; end if;
  foreach x in array coalesce(p_domains, '{}') loop
    x := regexp_replace(lower(btrim(coalesce(x, ''))), '^@', '');
    if x = '' then continue; end if;
    if x !~ '^([a-z0-9._%+-]+@)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or char_length(x) > 200 then
      return 'Enter a domain like college.edu, or a complete address like school@gmail.com, one on each line.';
    end if;
    if desk._public_domain(x) then return x || ' is open to everybody. Enter the institution''s complete address instead, like school@' || case when x like '%.%' then x else 'gmail.com' end || '.'; end if;
    if not (x = any (v)) then v := v || x; end if;
  end loop;
  select coalesce(jsonb_agg(domain order by domain), '[]'::jsonb) into v_before from core.official_domain where account_id = p_account;
  delete from core.official_domain where account_id = p_account and not (domain = any (v));
  insert into core.official_domain (account_id, domain, added_by) select p_account, d, p_actor_user from unnest(v) d on conflict do nothing;
  v_after := to_jsonb(v);
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, null, p_actor_user, p_actor_email, 'core.official_domains_set', 'institution_account', p_account::text,
          jsonb_build_object('before', v_before, 'after', v_after, 'via', p_via));
  return null;
end $$;
notify pgrst, 'reload schema';
