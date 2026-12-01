-- Eternity Alumni demo (0373): one fictional college's alumni network with eight demo logins (seven office roles and a verified alumnus),
-- rebuilt every night so it stays clean. Same pattern as Desk 0348, Finance 0326 and HR 0285.
--   * alum.demo_site         marks THE demo organisation (the only one the rebuild ever touches)
--   * alum.is_demo()         is the signed-in person a demo login (email ends @alum-demo.example.test)
--   * demo guard             demo logins cannot change sign-in, billing, roles or the organisation
--   * alum.demo_login_ok / alum.demo_flag   the Worker's checks before it signs a demo button in (service role only)
--   * alum.demo_rebuild()    wipes and rebuilds the demo organisation (database owner only; pg_cron nightly)
-- The eight logins are made by scripts/demo-alumni.mjs (random shared password kept in .env.tokens.local and a Worker secret
-- ALUM_DEMO_PASSWORD): owner, admin, finance, chapter, batch, moderator, viewer, alumnus @alum-demo.example.test.
-- EXTENSION POINT for every package: after the base is built, the rebuild calls every function named
--   alum.demo_extend_<anything>(p_org uuid, p_users jsonb)   p_users = {"owner","admin","finance","chapter","batch","moderator","viewer","alumnus": uuid}
-- in name order (a failing one is reported in the result, never stops the rebuild). The function runs as the database owner;
-- act as a demo login with alum._demo_as(user) so the real checks run, and end with alum._demo_as(null).
-- alum.demo_extend_a (below) makes the made-up network: alumni across batches and programmes (verified, waiting, rejected),
-- chapters (when package C's tables exist), events with RSVPs, jobs, news, campaigns and 80G donations through the real rules.
begin;

create table if not exists alum.demo_site (
  one    boolean primary key default true check (one),
  org_id uuid not null
);
alter table alum.demo_site enable row level security;
revoke all on alum.demo_site from public, anon, authenticated;
grant select on alum.demo_site to service_role;

create or replace function alum.is_demo() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(lower(auth.jwt() ->> 'email') like '%@alum-demo.example.test', false)
$$;
grant execute on function alum.is_demo() to authenticated, anon, service_role;

create or replace function alum.demo_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if alum.is_demo() then
    raise exception 'This is a demo login, so this change is switched off.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $g$
declare t text;
begin
  foreach t in array array['core.membership', 'core.subscription', 'core.organisation', 'alum.role_grant', 'alum.team', 'alum.invoice', 'alum.billing_event'] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists alum_demo_guard on %s', t);
      execute format('create trigger alum_demo_guard before insert or update or delete on %s for each row execute function alum.demo_guard()', t);
    end if;
  end loop;
end $g$;

-- A demo login keeps its email and password, whoever asks (a direct call to the auth API too).
create or replace function alum.demo_guard_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(old.email) like '%@alum-demo.example.test'
     and ((old.encrypted_password is not null and old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password)
          or new.email is distinct from old.email) then
    raise exception 'Demo logins keep their password and email.';
  end if;
  return new;
end $$;
drop trigger if exists alum_demo_guard_auth_user on auth.users;
create trigger alum_demo_guard_auth_user before update of encrypted_password, email on auth.users
  for each row execute function alum.demo_guard_auth_user();
revoke all on function alum.demo_guard_auth_user(), alum.demo_guard() from public, anon, authenticated;

-- the office roles are members of the demo organisation; the alumnus is only an alumnus record in it
create or replace function alum.demo_login_ok(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where lower(u.email) = lower(btrim(p_email)) and lower(u.email) like '%@alum-demo.example.test'
      and (exists (select 1 from core.membership m join alum.demo_site s on s.org_id = m.org_id where m.user_id = u.id and m.status = 'active')
        or exists (select 1 from alum.member a join alum.demo_site s on s.org_id = a.org_id where a.user_id = u.id)))
$$;
revoke all on function alum.demo_login_ok(text) from public, anon, authenticated;
grant execute on function alum.demo_login_ok(text) to service_role;

-- A demo login is marked in its app_metadata (only the server can write it); the sign-in checks then skip the second step.
create or replace function alum.demo_flag(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.demo_login_ok(p_email) then return false; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"demo": true}'::jsonb
   where lower(email) = lower(btrim(p_email)) and coalesce(raw_app_meta_data ->> 'demo', '') <> 'true';
  return true;
end $$;
revoke all on function alum.demo_flag(text) from public, anon, authenticated;
grant execute on function alum.demo_flag(text) to service_role;

-- The shared "set your password" / "reset 2-step" check (0293) refuses alumni demo logins too (live definition patched in place).
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.app_person_access(text,uuid,uuid,text)'::regprocedure);
  if d not like '%alum-demo.example.test%' then
    d2 := replace(d, 'u.raw_app_meta_data ->> ''demo'' = ''true''', 'lower(u.email) like ''%@alum-demo.example.test'' or u.raw_app_meta_data ->> ''demo'' = ''true''');
    if d2 = d then raise exception 'person_access demo patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- ============================================================ helpers (database owner only)
create or replace function alum._demo_as(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null then
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_user, 'role', 'authenticated', 'email', (select u.email from auth.users u where u.id = p_user))::text, true);
  end if;
end $$;
revoke all on function alum._demo_as(uuid) from public, anon, authenticated, service_role;

-- Remove every row of one organisation (alum and core), table by table; triggers are switched off for the delete.
create or replace function alum._demo_wipe(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  execute 'set local session_replication_role = replica';
  delete from core.product_access where membership_id in (select m.id from core.membership m where m.org_id = p_org);
  for r in select n.nspname, c.relname
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where n.nspname in ('alum', 'core') and c.relkind in ('r', 'p') and not c.relispartition
             and not (n.nspname = 'alum' and c.relname = 'demo_site')
             and not (n.nspname = 'core' and c.relname = 'organisation') loop
    execute format('delete from %I.%I where org_id = $1', r.nspname, r.relname) using p_org;
  end loop;
  delete from core.organisation where id = p_org;
  execute 'set local session_replication_role = origin';
end $$;

create or replace function alum.demo_remove() returns void
language plpgsql security definer set search_path = '' as $$
declare v_site alum.demo_site;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can remove the demo';
  end if;
  select * into v_site from alum.demo_site where one;
  if found then
    perform alum._demo_wipe(v_site.org_id);
    delete from alum.demo_site where one;
  end if;
end $$;
revoke all on function alum._demo_wipe(uuid), alum.demo_remove() from public, anon, authenticated, service_role;

-- ============================================================ the rebuild
create or replace function alum.demo_rebuild() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_suffix constant text := '@alum-demo.example.test';
  o uuid; v_site alum.demo_site; v_plan uuid; v_users jsonb;
  u_owner uuid; u_admin uuid; u_fin uuid; u_chap uuid; u_batch uuid; u_mod uuid; u_view uuid; u_alum uuid;
  r record; v_failed jsonb := '[]'::jsonb; v_ext int := 0;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can rebuild the demo';
  end if;
  select id into u_owner from auth.users where lower(email) = 'owner' || v_suffix;
  select id into u_admin from auth.users where lower(email) = 'admin' || v_suffix;
  select id into u_fin   from auth.users where lower(email) = 'finance' || v_suffix;
  select id into u_chap  from auth.users where lower(email) = 'chapter' || v_suffix;
  select id into u_batch from auth.users where lower(email) = 'batch' || v_suffix;
  select id into u_mod   from auth.users where lower(email) = 'moderator' || v_suffix;
  select id into u_view  from auth.users where lower(email) = 'viewer' || v_suffix;
  select id into u_alum  from auth.users where lower(email) = 'alumnus' || v_suffix;
  if u_owner is null or u_admin is null or u_fin is null or u_chap is null or u_batch is null or u_mod is null or u_view is null or u_alum is null then
    if not exists (select 1 from alum.demo_site) and u_owner is null and u_admin is null then return null; end if;
    raise exception 'The demo logins are missing: run scripts/demo-alumni.mjs first';
  end if;

  select * into v_site from alum.demo_site where one;
  if found then
    o := v_site.org_id;
    perform alum._demo_wipe(o);
  else
    o := gen_random_uuid();
    insert into alum.demo_site (org_id) values (o);
  end if;

  -- organisation, people with access, plan (paid far ahead: the demo is never read-only and never billed)
  insert into core.organisation (id, name, kind, state, billing_email)
  values (o, 'Demo — Eternity College', 'college', 'Karnataka', 'owner' || v_suffix);
  insert into core.membership (org_id, user_id, role) values
    (o, u_owner, 'owner'), (o, u_admin, 'member'), (o, u_fin, 'member'), (o, u_chap, 'member'), (o, u_batch, 'member'), (o, u_mod, 'member'), (o, u_view, 'member');
  insert into core.product_access (membership_id, product_code) select m.id, 'alumni' from core.membership m where m.org_id = o;
  select id into v_plan from core.plan where code = 'alum_large';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, current_period_end)
  values (o, 'alumni', v_plan, 'active', now(), now() + interval '20 years');
  insert into alum.role_grant (org_id, user_id, role, scope) values
    (o, u_admin, 'office_admin', '{}'), (o, u_fin, 'finance', '{}'), (o, u_chap, 'chapter_admin', '{"chapters":[]}'),
    (o, u_batch, 'batch_admin', '{"batches":[2014,2015]}'), (o, u_mod, 'moderator', '{}'), (o, u_view, 'viewer', '{}');

  v_users := jsonb_build_object('owner', u_owner, 'admin', u_admin, 'finance', u_fin, 'chapter', u_chap, 'batch', u_batch,
                                'moderator', u_mod, 'viewer', u_view, 'alumnus', u_alum);

  -- the real set-up, as the owner
  perform alum._demo_as(u_owner);
  perform alum.setup(o);
  update alum.settings set display_name = 'Eternity College Alumni Association', brand_name = 'Demo — Eternity College Alumni', org_kind = 'college' where org_id = o;
  perform alum._demo_as(null);

  -- the made-up network, then every other package's demo content
  for r in select p.proname from pg_proc p where p.pronamespace = 'alum'::regnamespace and p.proname like 'demo\_extend\_%'
             and p.pronargs = 2 order by p.proname loop
    begin
      execute format('select alum.%I($1, $2)', r.proname) using o, v_users;
      v_ext := v_ext + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('function', r.proname, 'error', sqlerrm);
    end;
    perform alum._demo_as(null);
  end loop;

  perform alum._demo_as(null);
  return jsonb_build_object('org', o, 'alumni', (select count(*) from alum.member where org_id = o),
                            'donations', (select count(*) from alum.donation where org_id = o), 'extensions_run', v_ext, 'extensions_failed', v_failed);
end $fn$;
revoke all on function alum.demo_rebuild() from public, anon, authenticated, service_role;

-- ============================================================ the college's alumni network
create or replace function alum.demo_extend_a(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_admin uuid := (p_users ->> 'admin')::uuid; u_fin uuid := (p_users ->> 'finance')::uuid; u_alum uuid := (p_users ->> 'alumnus')::uuid;
  u_chap uuid := (p_users ->> 'chapter')::uuid;
  firsts constant text[] := array['Aarav','Ananya','Rohit','Meera','Imran','Kavya','Arjun','Sana','Vikram','Lakshmi','Neha','Ramesh','Farah','Pradeep','Anita','Tanvi','Karan','Divya','Sanjay','Pooja','Naveen','Isha','Manish','Rhea','Yash','Nandini','Harish','Sneha','Faisal','Deepa'];
  lasts constant text[] := array['Rao','Menon','Sheikh','Iyer','Das','Khan','Joshi','Varma','Pillai','Kulkarni','Gupta','Siddiqui','Kumar','Bose','Shah','Nair','Reddy','Patil','Mishra','Banerjee'];
  progs constant text[] := array['B.Tech Computer Science','B.Tech Mechanical','B.Com','MBA','BBA','B.Sc Physics','B.A. Economics'];
  cities constant text[] := array['Bengaluru','Mysuru','Mumbai','Pune','Hyderabad','Chennai','Delhi','Dubai','Singapore','London'];
  countries constant text[] := array['India','India','India','India','India','India','India','United Arab Emirates','Singapore','United Kingdom'];
  cos constant text[] := array['Infosys','Wipro','TCS','Deloitte','HDFC Bank','Flipkart','Zoho','Larsen & Toubro','Self-employed','Government of Karnataka'];
  titles constant text[] := array['Software Engineer','Senior Analyst','Manager','Consultant','Entrepreneur','Teacher','Product Manager','Accountant'];
  i int; v_camp1 bigint; v_camp2 bigint; v_camp3 bigint; v_mid bigint; n_members int; ch1 bigint; ch2 bigint; ch3 bigint; ch4 bigint;
begin
  -- institution and tax details, as the office admin (made-up numbers: PAN and 80G registration are not real)
  perform alum._demo_as(u_admin);
  update alum.settings set address = 'Eternity College, Ring Road, Bengaluru 560001', pan = 'AAATE1234F', reg_80g = 'AAATE1234FF20214/2026-27',
         reg_80g_valid_until = (current_date + interval '2 years')::date, fcra_registered = false, join_open = true where org_id = p_org;

  -- alumni across fifteen batches and seven programmes: verified, a few waiting, one rejected
  insert into alum.member (org_id, full_name, email, phone, batch_year, programme, roll_number, company, job_title, higher_studies, city, country, status, show_in_directory, source)
  select p_org,
         firsts[1 + (g % 30)] || ' ' || lasts[1 + ((g * 7) % 20)],
         'alumnus' || g || '@example.test',
         '98' || lpad((10000000 + g * 7919)::text, 8, '0'),
         (2008 + (g % 15))::smallint,
         progs[1 + (g % 7)],
         'EC' || right((2008 + (g % 15))::text, 2) || '-' || lpad((100 + g)::text, 4, '0'),
         case when g % 6 = 0 then null else cos[1 + (g % 10)] end,
         case when g % 6 = 0 then null else titles[1 + (g % 8)] end,
         case when g % 9 = 0 then 'M.S. at a university abroad' end,
         cities[1 + (g % 10)], countries[1 + (g % 10)],
         case when g > 66 then 'pending' when g = 66 then 'rejected' else 'verified' end,
         g % 5 <> 0,
         case when g > 66 then 'self' else 'import' end
  from generate_series(1, 70) g;
  select count(*) into n_members from alum.member where org_id = p_org;

  -- the demo alumnus (signs in as a verified alumnus of the 2016 batch)
  insert into alum.member (org_id, full_name, email, batch_year, programme, roll_number, company, job_title, city, country, status, show_in_directory, source, user_id)
  values (p_org, 'Demo Alumnus', 'alumnus@alum-demo.example.test', 2016, 'B.Tech Computer Science', 'EC16-0001', 'Zoho', 'Software Engineer', 'Bengaluru', 'India', 'verified', true, 'admin', u_alum)
  returning id into v_mid;

  -- events and RSVPs
  insert into alum.event (org_id, title, starts_at, venue, online_url, description, capacity)
  values
    (p_org, 'Annual alumni reunion', now() + interval '45 days', 'Eternity College campus, Bengaluru', null, 'Meet your batch, walk the campus and hear from the principal. Open to every batch.', 400),
    (p_org, 'Career talk: moving into product management', now() + interval '12 days', null, 'https://meet.example.test/pm-talk', 'Three alumni share how they moved into product roles.', 200),
    (p_org, 'Bengaluru alumni meetup', now() + interval '24 days', 'A cafe in Indiranagar, Bengaluru', null, 'An informal evening for alumni living in Bengaluru.', 60),
    (p_org, 'Founders panel (past)', now() - interval '40 days', 'Eternity College auditorium', null, 'Alumni founders on their first three years.', 150);
  insert into alum.rsvp (org_id, event_id, member_id, status)
  select p_org, e.id, m.id, case when m.id % 7 = 0 then 'not_going' else 'going' end
    from alum.event e join alum.member m on m.org_id = p_org and m.status = 'verified' and m.id % 3 <> 0 and (m.id + e.id) % 2 = 0
   where e.org_id = p_org
    on conflict do nothing;
  insert into alum.rsvp (org_id, event_id, member_id, status) select p_org, e.id, v_mid, 'going' from alum.event e where e.org_id = p_org and e.title like 'Annual%'
    on conflict (event_id, member_id) do update set status = 'going';

  -- jobs and news
  insert into alum.job (org_id, title, company, location, apply_url, description, closes_on, member_id)
  select p_org, 'Software engineer, backend', 'Zoho', 'Chennai', 'https://careers.example.test/backend', 'Two years of experience preferred; freshers from the college are welcome to apply.', current_date + 30, m.id
    from alum.member m where m.org_id = p_org and m.company = 'Zoho' limit 1;
  insert into alum.job (org_id, title, company, location, apply_url, description, closes_on)
  values (p_org, 'Management trainee', 'HDFC Bank', 'Mumbai', 'https://careers.example.test/trainee', 'Open to MBA and B.Com graduates of the last three years.', current_date + 21),
         (p_org, 'Assistant professor, Physics', 'Eternity College', 'Bengaluru', 'mailto:careers@example.test', 'The college is hiring from its own alumni first.', current_date + 45);
  insert into alum.post (org_id, title, body)
  values (p_org, 'Reunion dates announced', 'The annual reunion is on the dates shown under Events. Registration is open to every batch; bring your batchmates.'),
         (p_org, 'Scholarship fund crosses its first target', 'Thanks to over twenty alumni donors, the Eternity Scholarship Fund has crossed its first target and will support six students this year.'),
         (p_org, 'Alumni achievement: national award', 'Congratulations to a 2012 graduate on receiving a national award for work in rural education.');

  -- campaigns and donations through the real rules (80G receipts only when the law allows), as finance
  perform alum._demo_as(null);
  insert into alum.campaign (org_id, title, description, goal, fund_type, eligible_80g)
  values (p_org, 'Eternity Scholarship Fund', 'Scholarships for students who cannot afford the fee. Gifts are added to the corpus.', 2500000, 'corpus', true) returning id into v_camp1;
  insert into alum.campaign (org_id, title, description, goal, fund_type, eligible_80g)
  values (p_org, 'Digital library archive', 'Digitise forty years of the college library archive.', 500000, 'specific', true) returning id into v_camp2;
  insert into alum.campaign (org_id, title, description, goal, fund_type, eligible_80g)
  values (p_org, 'Annual giving', 'Small gifts for day-to-day needs. Not eligible for 80G.', null, 'general', false) returning id into v_camp3;
  perform alum._demo_as(u_fin);
  for i in 1..26 loop
    insert into alum.donation (org_id, campaign_id, member_id, donor_name, donor_email, donor_pan, donor_address, donor_citizenship, amount, mode, reference, donated_on)
    select p_org, case when i % 5 = 0 then v_camp3 when i % 3 = 0 then v_camp2 else v_camp1 end, m.id, m.full_name, m.email,
           case when i % 8 = 0 then null else chr(65 + (i % 26)) || 'BCDE' || lpad((1000 + i)::text, 4, '0') || chr(65 + ((i * 7) % 26)) end,
           m.city || ', ' || m.country,
           'indian',
           (array[1000, 2500, 5000, 10000, 25000, 51000, 100000])[1 + (i % 7)],
           (array['upi', 'card', 'bank_transfer', 'cheque', 'cash'])[1 + (i % 5)],
           'DEMO-' || lpad(i::text, 4, '0'),
           current_date - (i * 7)
      from alum.member m where m.org_id = p_org and m.status = 'verified' and m.email like 'alumnus%@example.test' order by m.id offset i limit 1;
  end loop;
  perform alum._demo_as(null);

  -- chapters and groups: only when package C's tables are there (dynamic, so this migration applies either way)
  if to_regclass('alum.chapter') is not null and to_regclass('alum.chapter_member') is not null then
    begin
      perform alum._demo_as(u_admin);
      execute 'insert into alum.chapter (org_id, name, kind, description, join_policy) values ($1, ''Bengaluru chapter'', ''city'', ''Alumni living in and around Bengaluru.'', ''open'') returning id' into ch1 using p_org;
      execute 'insert into alum.chapter (org_id, name, kind, description, join_policy) values ($1, ''Gulf chapter'', ''country'', ''Alumni working in the Gulf countries.'', ''open'') returning id' into ch2 using p_org;
      execute 'insert into alum.chapter (org_id, name, kind, description, join_policy, batch_year) values ($1, ''Batch of 2014'', ''batch'', ''Everyone who joined in 2010 and left in 2014.'', ''open'', 2014) returning id' into ch3 using p_org;
      execute 'insert into alum.chapter (org_id, name, kind, description, join_policy) values ($1, ''Entrepreneurs'', ''interest'', ''Founders and people thinking of becoming one.'', ''approval'') returning id' into ch4 using p_org;
      execute 'insert into alum.chapter_member (org_id, chapter_id, member_id, role)
               select $1, $2, m.id, ''member'' from alum.member m where m.org_id = $1 and m.status = ''verified'' and m.city = ''Bengaluru'' on conflict do nothing' using p_org, ch1;
      execute 'insert into alum.chapter_member (org_id, chapter_id, member_id, role)
               select $1, $2, m.id, ''member'' from alum.member m where m.org_id = $1 and m.status = ''verified'' and m.country = ''United Arab Emirates'' on conflict do nothing' using p_org, ch2;
      execute 'insert into alum.chapter_member (org_id, chapter_id, member_id, role)
               select $1, $2, m.id, ''member'' from alum.member m where m.org_id = $1 and m.status = ''verified'' and m.batch_year = 2014 on conflict do nothing' using p_org, ch3;
      execute 'insert into alum.chapter_member (org_id, chapter_id, member_id, role)
               select $1, $2, m.id, ''member'' from alum.member m where m.org_id = $1 and m.status = ''verified'' and m.job_title = ''Entrepreneur'' on conflict do nothing' using p_org, ch4;
      execute 'insert into alum.chapter_member (org_id, chapter_id, member_id, role) values ($1, $2, $3, ''member'') on conflict do nothing' using p_org, ch1, v_mid;
      perform alum._demo_as(null);
      -- the demo chapter admin looks after the first two chapters
      update alum.role_grant set scope = jsonb_build_object('chapters', jsonb_build_array(ch1, ch2)) where org_id = p_org and user_id = u_chap and role = 'chapter_admin';
    exception when others then
      perform alum._demo_as(null);
      raise notice 'demo chapters skipped: %', sqlerrm;
    end;
  end if;
end $fn$;
revoke all on function alum.demo_extend_a(uuid, jsonb) from public, anon, authenticated, service_role;

-- nightly, just after midnight in India
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'alum-demo-rebuild';
    perform cron.schedule('alum-demo-rebuild', '45 18 * * *', 'select alum.demo_rebuild();');
  end if;
end $c$;

notify pgrst, 'reload schema';
commit;
