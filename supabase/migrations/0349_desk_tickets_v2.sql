-- Eternity Desk, package B (1 of 2): ticket core.
-- Ticket types and forms, categories as a tree, teams and queues, assignment rules, references with a check digit,
-- the conversation (public replies, internal notes, formal notices), canned replies and macros, attachments on a private
-- file store, merge / link / tags / watchers, a timeline, the import hook, and the staff and student request starter.
-- Needs 0058, 0293* and A's 0346 (desk.has_role, desk.can_work, desk.can_see_ticket, desk.notify, desk._access_system).
-- Idempotent. No seed data: desk.install_starter(org) is called by an admin.
--
-- CONTRACT for packages C, D, E, F (names fixed; read before coding against the ticket):
--   desk.ticket new columns: ref text (unique per org, format PREFIX-YY-NNNNNNC), type_id, team_id, answers jsonb, source_product,
--     source_ref (unique per org when set), anonymous, confidential (set from the type; never turned off), requester_person_ref,
--     requester_kind (student|parent|staff|other), requester_verified, channel_ref, campus_ref, merged_into, tags text[],
--     needs_attention (requester spoke last), last_message_at, assigned_at.
--   status literals: open | in_progress | waiting (= waiting on requester: pause the SLA clock) | on_hold (pause too) | resolved | closed.
--   kind literals: request | complaint | grievance | incident.  source literals: web | agent | email | api | import.
--   desk.message new columns: formal (a formal notice: shown to the requester even on a confidential ticket), via, mentions.
--   desk.ticket_type(workflow_id is a plain bigint for D), desk.team_unit(business_hours_id is a plain bigint for C).
--   Triggers added: b_ticket_core (before insert/update on ticket), b_ticket_events (after), a_message_window (before insert on message),
--     b_message_after (after). They never replace ticket_rules / message_rules (0058); C may replace those freely.
--   Hooks you may replace: desk.expected_by(desk.ticket) (tracker date; C returns the SLA due), desk._public_stages(ticket bigint) (D returns the
--     statutory stages as jsonb [{name,status,due_at}]).
--   Service-role entry points (no browser): desk.create_ticket(org, jsonb) -> {id, ref, token, created}, desk.add_requester_message(ticket, body, via,
--     channel_ref, attachments jsonb) -> message id, desk.import_ticket(org, source_product, source_ref, payload) -> {ticket_id, ref, public_token, created},
--     desk.import_tickets_admin(org, rows jsonb) (a desk admin; at most 200 rows), desk.ref_normalize(text).
--   Agent RPCs (user session): desk.log_ticket, assign_ticket, claim_ticket, agent_reply, apply_macro, merge_ticket, link_ticket, watch_ticket,
--     attachment_add, queue_counts, team_counts, install_starter.
begin;

-- ============================================================ 1. settings and the reference
alter table desk.settings add column if not exists ref_prefix text;
alter table desk.settings add column if not exists reopen_days integer not null default 7;
alter table desk.settings add column if not exists close_after_days integer not null default 7;
alter table desk.settings add column if not exists portal_origins text[] not null default '{}';
do $s$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.settings'::regclass and conname = 'settings_ref_prefix_ck') then
    alter table desk.settings add constraint settings_ref_prefix_ck check (ref_prefix is null or ref_prefix ~ '^[A-Z]{2,6}$');
    alter table desk.settings add constraint settings_reopen_days_ck check (reopen_days between 0 and 90);
    alter table desk.settings add constraint settings_close_after_ck check (close_after_days between 0 and 90);
    alter table desk.settings add constraint settings_origins_ck check (cardinality(portal_origins) <= 10);
  end if;
end $s$;
create unique index if not exists settings_ref_prefix_uq on desk.settings (ref_prefix) where ref_prefix is not null;

-- The prefix can only change before the first ticket exists.
create or replace function desk.b_settings_ref() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.ref_prefix is distinct from old.ref_prefix and old.ref_prefix is not null
     and exists (select 1 from desk.ticket t where t.org_id = new.org_id) then
    raise exception 'The reference prefix cannot change once requests exist';
  end if;
  return new;
end $$;
drop trigger if exists b_settings_ref on desk.settings;
create trigger b_settings_ref before update on desk.settings for each row execute function desk.b_settings_ref();

-- Luhn check digit over a string of digits.
create or replace function desk._luhn(p text) returns integer language plpgsql immutable as $$
declare s integer := 0; dbl boolean := true; d integer; i integer;
begin
  for i in reverse length(p)..1 loop
    d := substr(p, i, 1)::integer;
    if dbl then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    s := s + d; dbl := not dbl;
  end loop;
  return (10 - s % 10) % 10;
end $$;

-- Any case, with or without dashes or spaces. Returns the canonical reference, or null when it is malformed or the check digit is wrong.
create or replace function desk.ref_normalize(p text) returns text language plpgsql immutable as $$
declare s text := upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')); m text[];
begin
  m := regexp_match(s, '^([A-Z]{2,6})([0-9]{2})([0-9]{6,12})([0-9])$');
  if m is null then return null; end if;
  if desk._luhn(m[3]) <> m[4]::integer then return null; end if;
  return m[1] || '-' || m[2] || '-' || m[3] || m[4];
end $$;

-- The reference of every ticket ever issued; never reused (append-only).
create table if not exists desk.ref_log (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  ref        text not null,
  yy         smallint not null,
  seq        integer not null,
  ticket_id  bigint,
  created_at timestamptz not null default now(),
  primary key (org_id, ref),
  unique (org_id, yy, seq)
);
create or replace function desk.ref_log_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The reference log cannot be changed';
end $$;
drop trigger if exists ref_log_no_change on desk.ref_log;
create trigger ref_log_no_change before update or delete on desk.ref_log for each row execute function desk.ref_log_append_only();

-- 2-6 capital letters from the organisation's name, unique across organisations; stored at the first ticket.
create or replace function desk._ref_prefix(p_org uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v text; nm text; base text; cand text; w text; ini text := ''; i integer;
begin
  select ref_prefix into v from desk.settings where org_id = p_org;
  if v is not null then return v; end if;
  select upper(regexp_replace(o.name, '[^A-Za-z ]', ' ', 'g')) into nm from core.organisation o where o.id = p_org;
  for w in select x from regexp_split_to_table(btrim(coalesce(nm, '')), '\s+') x where x <> '' and x not in ('OF', 'THE', 'AND', 'FOR') loop
    ini := ini || left(w, 1);
  end loop;
  base := case when length(ini) >= 2 then left(ini, 6) when length(replace(coalesce(nm, ''), ' ', '')) >= 2 then left(replace(nm, ' ', ''), 3) else 'DSK' end;
  cand := base;
  if exists (select 1 from desk.settings s where s.ref_prefix = cand and s.org_id <> p_org) then
    for i in 1..26 loop
      cand := (case when length(base) >= 6 then left(base, 5) else base end) || chr(64 + i);
      exit when not exists (select 1 from desk.settings s where s.ref_prefix = cand and s.org_id <> p_org);
    end loop;
    while exists (select 1 from desk.settings s where s.ref_prefix = cand and s.org_id <> p_org) loop
      cand := '';
      for i in 1..6 loop cand := cand || chr(65 + floor(random() * 26)::int); end loop;
    end loop;
  end if;
  update desk.settings set ref_prefix = cand where org_id = p_org and ref_prefix is null;
  return coalesce((select ref_prefix from desk.settings where org_id = p_org), cand);
end $$;

-- Next reference for an organisation at a moment (India time year). Serialised by a lock on the organisation's series row.
create or replace function desk._next_ref(p_org uuid, p_at timestamptz, p_ticket bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_pre text := desk._ref_prefix(p_org); v_yy smallint := (extract(year from (p_at at time zone 'Asia/Kolkata'))::int % 100); v_seq integer; v_digits text; v_ref text;
begin
  insert into desk.series (org_id, current) values (p_org, 0) on conflict (org_id) do nothing;
  perform 1 from desk.series where org_id = p_org for update;
  select coalesce(max(l.seq), 0) + 1 into v_seq from desk.ref_log l where l.org_id = p_org and l.yy = v_yy;
  v_digits := lpad(v_seq::text, 6, '0');
  v_ref := v_pre || '-' || lpad(v_yy::text, 2, '0') || '-' || v_digits || desk._luhn(v_digits)::text;
  insert into desk.ref_log (org_id, ref, yy, seq, ticket_id) values (p_org, v_ref, v_yy, v_seq, p_ticket);
  return v_ref;
end $$;

-- ============================================================ 2. types, forms, categories, teams
create table if not exists desk.form (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  created_at  timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
create table if not exists desk.form_field (
  id        bigint generated always as identity primary key,
  org_id    uuid not null,
  form_id   bigint not null,
  key       text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label     text not null check (char_length(btrim(label)) between 1 and 120),
  kind      text not null check (kind in ('text', 'longtext', 'select', 'multiselect', 'date', 'number', 'file', 'student_ref')),
  required  boolean not null default false,
  options   jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 50),
  show_if   jsonb check (show_if is null or jsonb_typeof(show_if) = 'object'),
  help      text check (help is null or char_length(help) <= 300),
  sort      integer not null default 0,
  active    boolean not null default true,
  unique (form_id, key),
  foreign key (org_id, form_id) references desk.form (org_id, id) on delete cascade
);

create table if not exists desk.team_unit (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 1 and 100),
  department        text check (department is null or char_length(department) <= 100),
  campus_ref        text check (campus_ref is null or char_length(campus_ref) <= 100),
  lead_user         uuid references auth.users(id) on delete set null,
  business_hours_id bigint,                     -- package C
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
create table if not exists desk.team_member (
  org_id           uuid not null,
  team_id          bigint not null,
  user_id          uuid not null references auth.users(id) on delete cascade,
  last_assigned_at timestamptz,
  added_at         timestamptz not null default now(),
  primary key (team_id, user_id),
  foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete cascade
);
create index if not exists team_member_user on desk.team_member (user_id, org_id);

create table if not exists desk.ticket_type (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  name                text not null check (char_length(btrim(name)) between 1 and 100),
  kind                text not null default 'request' check (kind in ('request', 'complaint', 'grievance', 'incident')),
  description         text check (description is null or char_length(description) <= 300),
  audience            text not null default 'anyone' check (audience in ('anyone', 'student', 'parent', 'staff')),
  confidential        boolean not null default false,
  anonymous_allowed   boolean not null default false,
  allow_media         boolean not null default false,       -- audio and video evidence up to 25 MB
  form_id             bigint,
  default_team_id     bigint,
  default_priority    text not null default 'normal' check (default_priority in ('low', 'normal', 'high', 'urgent')),
  public              boolean not null default true,        -- appears on the portal and the requester API
  workflow_id         bigint,                               -- package D
  sort                integer not null default 0,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id),
  foreign key (org_id, form_id) references desk.form (org_id, id) on delete set null (form_id),
  foreign key (org_id, default_team_id) references desk.team_unit (org_id, id) on delete set null (default_team_id)
);

-- categories become a tree and may belong to one type (0058's unique (org, name) stays: setup() relies on it)
alter table desk.category add column if not exists parent_id bigint;
alter table desk.category add column if not exists type_id bigint;
alter table desk.category add column if not exists sort integer not null default 0;
do $c$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.category'::regclass and conname = 'category_parent_fk') then
    alter table desk.category add constraint category_parent_fk foreign key (org_id, parent_id) references desk.category (org_id, id) on delete set null (parent_id);
    alter table desk.category add constraint category_type_fk foreign key (org_id, type_id) references desk.ticket_type (org_id, id) on delete set null (type_id);
    alter table desk.category add constraint category_no_self check (parent_id is null or parent_id <> id);
  end if;
end $c$;

-- ============================================================ 3. ticket columns
alter table desk.ticket add column if not exists ref text;
alter table desk.ticket add column if not exists type_id bigint;
alter table desk.ticket add column if not exists team_id bigint;
alter table desk.ticket add column if not exists answers jsonb not null default '{}'::jsonb;
alter table desk.ticket add column if not exists source_product text;
alter table desk.ticket add column if not exists source_ref text;
alter table desk.ticket add column if not exists anonymous boolean not null default false;
alter table desk.ticket add column if not exists confidential boolean not null default false;
alter table desk.ticket add column if not exists requester_person_ref text;
alter table desk.ticket add column if not exists requester_kind text;
alter table desk.ticket add column if not exists requester_verified boolean not null default false;
alter table desk.ticket add column if not exists channel_ref text;
alter table desk.ticket add column if not exists campus_ref text;
alter table desk.ticket add column if not exists merged_into bigint;
alter table desk.ticket add column if not exists tags text[] not null default '{}';
alter table desk.ticket add column if not exists needs_attention boolean not null default false;
alter table desk.ticket add column if not exists last_message_at timestamptz;
alter table desk.ticket add column if not exists assigned_at timestamptz;

do $t$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'desk.ticket'::regclass and contype = 'c'
            and (pg_get_constraintdef(oid) like '%''in_progress''%' or pg_get_constraintdef(oid) like '%''grievance''%' or pg_get_constraintdef(oid) like '%''agent''%')
            and conname in ('ticket_status_check', 'ticket_kind_check', 'ticket_source_check') loop
    execute format('alter table desk.ticket drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'desk.ticket'::regclass and conname = 'ticket_status_ck2') then
    alter table desk.ticket add constraint ticket_status_ck2 check (status in ('open', 'in_progress', 'waiting', 'on_hold', 'resolved', 'closed'));
    alter table desk.ticket add constraint ticket_kind_ck2 check (kind in ('request', 'complaint', 'grievance', 'incident'));
    alter table desk.ticket add constraint ticket_source_ck2 check (source in ('web', 'agent', 'email', 'api', 'import'));
    alter table desk.ticket add constraint ticket_rkind_ck check (requester_kind is null or requester_kind in ('student', 'parent', 'staff', 'other'));
    alter table desk.ticket add constraint ticket_tags_ck check (cardinality(tags) <= 20);
    alter table desk.ticket add constraint ticket_pref_ck check (requester_person_ref is null or char_length(requester_person_ref) <= 120);
    alter table desk.ticket add constraint ticket_type_fk foreign key (org_id, type_id) references desk.ticket_type (org_id, id) on delete set null (type_id);
    alter table desk.ticket add constraint ticket_team_fk foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete set null (team_id);
    alter table desk.ticket add constraint ticket_merged_fk foreign key (org_id, merged_into) references desk.ticket (org_id, id) on delete set null (merged_into);
  end if;
end $t$;

-- backfill references for tickets that exist today (oldest first), then make the column mandatory
do $b$
declare r record;
begin
  for r in select id, org_id, created_at from desk.ticket where ref is null order by org_id, created_at, id loop
    update desk.ticket set ref = desk._next_ref(r.org_id, r.created_at, r.id) where id = r.id;
  end loop;
end $b$;
alter table desk.ticket alter column ref set not null;
create unique index if not exists ticket_ref_uq on desk.ticket (org_id, ref);
create unique index if not exists ticket_source_uq on desk.ticket (org_id, source_product, source_ref) where source_ref is not null;
create index if not exists ticket_team_status on desk.ticket (org_id, team_id, status);
create index if not exists ticket_type_idx on desk.ticket (org_id, type_id) where type_id is not null;
create index if not exists ticket_person on desk.ticket (org_id, requester_person_ref) where requester_person_ref is not null;
create index if not exists ticket_email on desk.ticket (org_id, requester_email) where requester_email is not null;
create index if not exists ticket_merged on desk.ticket (merged_into) where merged_into is not null;
create index if not exists ticket_tags on desk.ticket using gin (tags);
create index if not exists ticket_open_queue on desk.ticket (org_id, assignee_id, team_id) where status not in ('resolved', 'closed');
create index if not exists ticket_recent on desk.ticket (org_id, created_at desc, id desc);

-- the person's id when a ticket is anonymous: readable only by the server, never by agents
create table if not exists desk.anon_link (
  ticket_id  bigint primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  secret_person_ref text not null check (char_length(secret_person_ref) <= 120),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists anon_link_person on desk.anon_link (org_id, secret_person_ref);

-- message extras
alter table desk.message add column if not exists formal boolean not null default false;
alter table desk.message add column if not exists via text not null default 'portal';
alter table desk.message add column if not exists mentions uuid[] not null default '{}';
do $m$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'desk.message'::regclass and conname = 'message_via_ck') then
    alter table desk.message add constraint message_via_ck check (via in ('portal', 'email', 'agent', 'api', 'import', 'system'));
    alter table desk.message add constraint message_formal_ck check (not formal or (author_kind = 'agent' and not internal));
    alter table desk.message add constraint message_mentions_ck check (cardinality(mentions) <= 10);
  end if;
end $m$;
create index if not exists message_org_ticket on desk.message (org_id, ticket_id, id);

-- ============================================================ 4. rules, canned replies, macros
create table if not exists desk.assign_rule (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  name      text not null check (char_length(btrim(name)) between 1 and 100),
  sort      integer not null default 100,
  match     jsonb not null default '{}'::jsonb check (jsonb_typeof(match) = 'object'),   -- type_id, kind, category_id, campus, priority, source, keyword / keywords[]
  action    text not null check (action in ('team', 'user', 'round_robin', 'least_loaded')),
  team_id   bigint,
  user_id   uuid references auth.users(id) on delete set null,
  active    boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete cascade,
  check ((action = 'user' and user_id is not null) or (action <> 'user' and team_id is not null))
);
create index if not exists assign_rule_org on desk.assign_rule (org_id, sort, id) where active;

create table if not exists desk.canned (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  name      text not null check (char_length(btrim(name)) between 1 and 100),
  body      text not null check (char_length(btrim(body)) between 1 and 4000),
  scope     text not null default 'org' check (scope in ('org', 'team', 'personal')),
  team_id   bigint,
  owner_id  uuid default auth.uid() references auth.users(id) on delete cascade,
  active    boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (org_id, team_id) references desk.team_unit (org_id, id) on delete cascade,
  check (scope <> 'team' or team_id is not null)
);
create index if not exists canned_org on desk.canned (org_id, scope) where active;

create table if not exists desk.macro (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 100),
  reply_body     text check (reply_body is null or char_length(btrim(reply_body)) between 1 and 4000),
  internal_note  text check (internal_note is null or char_length(btrim(internal_note)) between 1 and 2000),
  set_status     text check (set_status is null or set_status in ('open', 'in_progress', 'waiting', 'on_hold', 'resolved', 'closed')),
  set_priority   text check (set_priority is null or set_priority in ('low', 'normal', 'high', 'urgent')),
  assign_team_id bigint,
  assign_me      boolean not null default false,
  add_tags       text[] not null default '{}' check (cardinality(add_tags) <= 5),
  scope          text not null default 'org' check (scope in ('org', 'personal')),
  owner_id       uuid default auth.uid() references auth.users(id) on delete cascade,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  foreign key (org_id, assign_team_id) references desk.team_unit (org_id, id) on delete set null (assign_team_id),
  check (reply_body is not null or internal_note is not null or set_status is not null or set_priority is not null or assign_team_id is not null or assign_me or cardinality(add_tags) > 0)
);

create table if not exists desk.blocked_requester (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  email      text check (email is null or email = lower(email)),
  person_ref text,
  reason     text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  check (email is not null or person_ref is not null)
);
create index if not exists blocked_org on desk.blocked_requester (org_id, email);

-- ============================================================ 5. timeline, links, watchers, attachments
create table if not exists desk.ticket_event (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  ticket_id   bigint not null,
  kind        text not null check (kind in ('created', 'assigned', 'status', 'priority', 'type', 'team', 'merged', 'reopened', 'tags', 'macro')),
  public      boolean not null default false,       -- shown to the requester in the tracker
  actor_user  uuid,
  data        jsonb not null default '{}'::jsonb,
  reason      text check (reason is null or char_length(reason) <= 300),
  created_at  timestamptz not null default now(),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists ticket_event_ticket on desk.ticket_event (ticket_id, id);

create table if not exists desk.ticket_link (
  org_id    uuid not null,
  a_id      bigint not null,
  b_id      bigint not null,
  kind      text not null default 'related' check (kind in ('related', 'duplicate_of', 'caused_by')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (a_id, b_id),
  foreign key (org_id, a_id) references desk.ticket (org_id, id) on delete cascade,
  foreign key (org_id, b_id) references desk.ticket (org_id, id) on delete cascade,
  check (a_id <> b_id)
);
create index if not exists ticket_link_b on desk.ticket_link (b_id);

create table if not exists desk.ticket_watcher (
  org_id    uuid not null,
  ticket_id bigint not null,
  user_id   uuid not null references auth.users(id) on delete cascade,
  added_at  timestamptz not null default now(),
  primary key (ticket_id, user_id),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists ticket_watcher_user on desk.ticket_watcher (user_id);

create table if not exists desk.attachment (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  ticket_id     bigint not null,
  message_id    bigint references desk.message(id) on delete cascade,
  r2_key        text not null unique check (char_length(r2_key) <= 420),
  name          text not null check (char_length(btrim(name)) between 1 and 200),
  size          integer not null check (size between 1 and 26214400),
  mime          text not null,
  sha256        text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  uploader_kind text not null check (uploader_kind in ('requester', 'agent', 'email', 'system')),
  uploader_user uuid,
  field_key     text,
  confidential  boolean not null default false,
  created_at    timestamptz not null default now(),
  foreign key (org_id, ticket_id) references desk.ticket (org_id, id) on delete cascade
);
create index if not exists attachment_ticket on desk.attachment (ticket_id, id);
create index if not exists attachment_message on desk.attachment (message_id) where message_id is not null;

-- stored-file clean-up queue (the database cannot call the file store; the app works through it)
create table if not exists desk.file_purge (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  r2_key     text primary key,
  attempts   integer not null default 0,
  last_error text,
  next_try   timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table if not exists desk.upload_note (
  r2_key     text primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists upload_note_old on desk.upload_note (created_at);

-- per-IP / per-organisation counters for the public pages and the requester API (no org column: not audited)
create table if not exists desk.rate_hit (
  scope  text not null,
  bucket bigint not null,
  n      integer not null default 0,
  primary key (scope, bucket)
);

-- ============================================================ 6. helpers
create or replace function desk._agent_name() returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), initcap(replace(replace(split_part(u.email, '@', 1), '.', ' '), '_', ' ')), 'Help desk')
  from auth.users u where u.id = auth.uid()
$$;

-- The ticket if the caller may work on it and see it; the same error either way (no confirming an invisible ticket exists).
create or replace function desk._agent_ticket(p_ticket bigint) returns desk.ticket
language plpgsql stable security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null or not desk.can_work(t.org_id) or not desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id) then
    raise exception 'Request not found';
  end if;
  return t;
end $$;

-- Hook for package C (SLA): the date the requester is told to expect an answer by.
create or replace function desk.expected_by(t desk.ticket) returns timestamptz language sql stable as $$ select t.resolve_by $$;
-- Hook for package D (statutory): [{name, status, due_at}] stages shown in the tracker.
create or replace function desk._public_stages(p_ticket bigint) returns jsonb language sql stable as $$ select '[]'::jsonb $$;

create or replace function desk._render(p_body text, t desk.ticket, p_agent text, p_org text) returns text language sql immutable as $$
  select replace(replace(replace(replace(p_body, '{requester}', t.requester_name), '{number}', t.ref), '{agent}', coalesce(p_agent, '')), '{org}', coalesce(p_org, ''))
$$;

-- Answers checked against the form. Strict: required fields must be present (portal, API, agents); lenient for imports and mail.
create or replace function desk.validate_answers(p_form bigint, p_answers jsonb, p_strict boolean default true) returns jsonb
language plpgsql stable set search_path = '' as $$
declare f record; v jsonb; out jsonb := '{}'::jsonb; vis boolean; s text; a jsonb := coalesce(p_answers, '{}'::jsonb);
begin
  if jsonb_typeof(a) <> 'object' then raise exception 'The details are not valid'; end if;
  if p_form is null then return '{}'::jsonb; end if;
  for f in select * from desk.form_field where form_id = p_form and active order by sort, id loop
    vis := true;
    if f.show_if is not null and f.show_if ? 'key' then
      s := coalesce(a ->> (f.show_if ->> 'key'), '');
      vis := case when f.show_if ? 'eq' then s = (f.show_if ->> 'eq')
                  when f.show_if ? 'in' then s in (select jsonb_array_elements_text(f.show_if -> 'in'))
                  else true end;
    end if;
    if not vis or f.kind = 'file' then continue; end if;
    v := a -> f.key;
    if v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if f.required and p_strict then raise exception '% is required', f.label; end if;
      continue;
    end if;
    case f.kind
      when 'text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 300 then raise exception '% is too long (300 characters at most)', f.label; end if;
      when 'student_ref' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 40 then raise exception '% is not valid', f.label; end if;
      when 'longtext' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 4000 then raise exception '% is too long (4,000 characters at most)', f.label; end if;
      when 'number' then
        if jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^-?[0-9]{1,15}(\.[0-9]{1,6})?$' then v := to_jsonb(((v #>> '{}'))::numeric);
        elsif jsonb_typeof(v) <> 'number' then raise exception '% must be a number', f.label; end if;
      when 'date' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '% must be a date', f.label; end if;
        begin perform (v #>> '{}')::date; exception when others then raise exception '% must be a real date', f.label; end;
      when 'select' then
        if jsonb_typeof(v) <> 'string' or not (f.options @> jsonb_build_array(v #>> '{}')) then raise exception 'Choose one of the listed options for %', f.label; end if;
      when 'multiselect' then
        if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20
           or exists (select 1 from jsonb_array_elements_text(v) e where not (f.options @> jsonb_build_array(e))) then
          raise exception 'Choose from the listed options for %', f.label; end if;
    end case;
    out := out || jsonb_build_object(f.key, v);
  end loop;
  return out;
end $$;

-- ============================================================ 7. ticket triggers
-- Assignment rules, in order, first match wins. One query for the rules, a bounded loop over at most 50 of them,
-- and for round robin / least loaded one query over the team (capped at 100 members).
create or replace function desk._auto_assign(p desk.ticket) returns desk.ticket
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket := p; r record; m jsonb; ok boolean; v_text text; kw text; v_user uuid;
begin
  if t.assignee_id is not null then return t; end if;
  for r in select * from desk.assign_rule where org_id = t.org_id and active order by sort, id limit 50 loop
    m := r.match; ok := true;
    if m ? 'type_id' and (m ->> 'type_id') ~ '^\d+$' and t.type_id is distinct from (m ->> 'type_id')::bigint then ok := false; end if;
    if ok and m ? 'category_id' and (m ->> 'category_id') ~ '^\d+$' and t.category_id is distinct from (m ->> 'category_id')::bigint then ok := false; end if;
    if ok and m ? 'kind' and t.kind is distinct from (m ->> 'kind') then ok := false; end if;
    if ok and m ? 'priority' and t.priority is distinct from (m ->> 'priority') then ok := false; end if;
    if ok and m ? 'source' and t.source is distinct from (m ->> 'source') then ok := false; end if;
    if ok and m ? 'campus' and lower(coalesce(t.campus_ref, '')) <> lower(coalesce(m ->> 'campus', '')) then ok := false; end if;
    if ok and (m ? 'keyword' or m ? 'keywords') then
      v_text := lower(t.subject || ' ' || t.description); ok := false;
      for kw in select lower(x) from jsonb_array_elements_text(case when m ? 'keywords' and jsonb_typeof(m -> 'keywords') = 'array' then m -> 'keywords' else jsonb_build_array(coalesce(m ->> 'keyword', '')) end) x loop
        if kw <> '' and position(kw in v_text) > 0 then ok := true; exit; end if;
      end loop;
    end if;
    continue when not ok;
    if r.action = 'team' then
      t.team_id := r.team_id;
    elsif r.action = 'user' then
      t.assignee_id := r.user_id; t.team_id := coalesce(t.team_id, r.team_id);
    elsif r.action = 'round_robin' then
      t.team_id := r.team_id;
      select m2.user_id into v_user from desk.team_member m2 where m2.team_id = r.team_id order by m2.last_assigned_at nulls first, m2.user_id limit 1;
      t.assignee_id := v_user;
    else
      t.team_id := r.team_id;
      select m2.user_id into v_user from desk.team_member m2
       left join lateral (select count(*) c from desk.ticket x where x.assignee_id = m2.user_id and x.org_id = t.org_id and x.status not in ('resolved', 'closed')) l on true
       where m2.team_id = r.team_id order by l.c, m2.last_assigned_at nulls first, m2.user_id limit 1;
      t.assignee_id := v_user;
    end if;
    if t.assignee_id is not null and t.team_id is not null then
      update desk.team_member set last_assigned_at = now() where team_id = t.team_id and user_id = t.assignee_id;
    end if;
    return t;
  end loop;
  return t;
end $$;

create or replace function desk.b_ticket_core() returns trigger language plpgsql security definer set search_path = '' as $$
declare ty desk.ticket_type; ok_cat boolean;
begin
  if tg_op = 'INSERT' then
    if new.type_id is not null then
      select * into ty from desk.ticket_type where org_id = new.org_id and id = new.type_id;
      if ty.id is null then raise exception 'That request type does not exist'; end if;
      new.kind := ty.kind;
      new.confidential := new.confidential or ty.confidential;
      if new.source <> 'agent' and new.priority = 'normal' then new.priority := ty.default_priority; end if;
      new.team_id := coalesce(new.team_id, ty.default_team_id);
      if ty.anonymous_allowed is false then new.anonymous := false; end if;
      if ty.form_id is not null then new.answers := desk.validate_answers(ty.form_id, new.answers, new.source in ('web', 'api', 'agent')); else new.answers := coalesce(new.answers, '{}'::jsonb); end if;
    end if;
    if new.anonymous then
      new.requester_name := 'Anonymous requester'; new.requester_email := null; new.requester_phone := null;
      -- the person's id is kept apart (anon_link) so the audit trail and agents never see it
      perform set_config('desk.anon_ref', coalesce(new.requester_person_ref, ''), true);
      new.requester_person_ref := null;
    end if;
    new.ref := desk._next_ref(new.org_id, new.created_at, new.id);
    new := desk._auto_assign(new);
    if new.assignee_id is not null then new.assigned_at := now(); end if;
    new.last_message_at := new.created_at;
  else
    if new.ref <> old.ref or new.source_product is distinct from old.source_product or new.source_ref is distinct from old.source_ref then
      raise exception 'These request details cannot be changed';
    end if;
    if old.confidential and not new.confidential then raise exception 'A confidential case cannot be made ordinary'; end if;
    if new.assignee_id is distinct from old.assignee_id then new.assigned_at := case when new.assignee_id is null then null else now() end; end if;
    if new.merged_into is not null and old.merged_into is null then
      if new.status <> 'closed' then new.status := 'closed'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists b_ticket_core on desk.ticket;
create trigger b_ticket_core before insert or update on desk.ticket for each row execute function desk.b_ticket_core();

-- the ref_log row learns its ticket id once the ticket exists
create or replace function desk.b_ticket_events() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'created', true, v_actor, jsonb_build_object('source', new.source));
    if new.anonymous and coalesce(current_setting('desk.anon_ref', true), '') <> '' then
      insert into desk.anon_link (ticket_id, org_id, secret_person_ref) values (new.id, new.org_id, current_setting('desk.anon_ref', true));
      perform set_config('desk.anon_ref', '', true);
    end if;
    if new.assignee_id is not null then
      insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'assigned', true, v_actor, jsonb_build_object('to', new.assignee_id, 'team', new.team_id));
      if new.assignee_id is distinct from v_actor then perform desk.notify(new.org_id, new.assignee_id, new.id, 'assigned'); end if;
    elsif new.team_id is not null then
      insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'team', false, v_actor, jsonb_build_object('to', new.team_id));
      perform desk.notify(new.org_id, tu.lead_user, new.id, 'new_in_queue') from desk.team_unit tu where tu.id = new.team_id and tu.lead_user is not null;
    end if;
    update desk.ref_log set ticket_id = new.id where org_id = new.org_id and ref = new.ref and ticket_id is null;
    return null;
  end if;
  if new.status is distinct from old.status then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data)
    values (new.org_id, new.id, case when old.status in ('resolved', 'closed') and new.status not in ('resolved', 'closed') then 'reopened' else 'status' end, true, v_actor,
            jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.assignee_id is distinct from old.assignee_id then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data)
    values (new.org_id, new.id, 'assigned', old.assignee_id is null, v_actor, jsonb_build_object('from', old.assignee_id, 'to', new.assignee_id, 'team', new.team_id));
    if new.assignee_id is not null and new.assignee_id is distinct from v_actor then perform desk.notify(new.org_id, new.assignee_id, new.id, 'assigned'); end if;
  end if;
  if new.team_id is distinct from old.team_id and new.assignee_id is not distinct from old.assignee_id then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'team', false, v_actor, jsonb_build_object('from', old.team_id, 'to', new.team_id));
  end if;
  if new.priority is distinct from old.priority then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'priority', false, v_actor, jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.type_id is distinct from old.type_id then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'type', false, v_actor, jsonb_build_object('from', old.type_id, 'to', new.type_id));
  end if;
  if new.merged_into is distinct from old.merged_into and new.merged_into is not null then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (new.org_id, new.id, 'merged', true, v_actor, jsonb_build_object('into', new.merged_into));
  end if;
  return null;
end $$;
drop trigger if exists b_ticket_events on desk.ticket;
create trigger b_ticket_events after insert or update on desk.ticket for each row execute function desk.b_ticket_events();

-- ============================================================ 8. message triggers
-- A requester message on a resolved or closed ticket is accepted only inside the reopen window (setting). Inside the
-- window the ticket is reopened here, before 0058's message_rules look at the status. Outside it: a clear refusal.
create or replace function desk.a_message_window() returns trigger language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; s desk.settings; v_since timestamptz;
begin
  select * into t from desk.ticket where id = new.ticket_id;
  if new.author_kind = 'requester' and t.status in ('resolved', 'closed') then
    select * into s from desk.settings where org_id = t.org_id;
    v_since := coalesce(t.closed_at, t.resolved_at, t.updated_at);
    if s.reopen_days = 0 or now() > v_since + make_interval(days => s.reopen_days) then
      raise exception 'This request was closed more than % days ago. Please raise a new one', s.reopen_days;
    end if;
    update desk.ticket set status = 'open' where id = t.id;
  end if;
  if t.merged_into is not null and new.author_kind = 'requester' then
    raise exception 'This request was merged into another one; please use the link you were given for that one';
  end if;
  return new;
end $$;
drop trigger if exists a_message_window on desk.message;
create trigger a_message_window before insert on desk.message for each row execute function desk.a_message_window();

create or replace function desk.b_message_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; w record; m uuid;
begin
  select * into t from desk.ticket where id = new.ticket_id;
  update desk.ticket set last_message_at = new.created_at,
         needs_attention = case when new.internal then needs_attention when new.author_kind = 'requester' then true else false end
   where id = new.ticket_id;
  if not new.internal and new.author_kind = 'requester' then
    if t.assignee_id is not null then perform desk.notify(t.org_id, t.assignee_id, t.id, 'requester_replied'); end if;
  end if;
  if not new.internal then
    for w in select user_id from desk.ticket_watcher where ticket_id = new.ticket_id and user_id is distinct from new.author_user_id limit 50 loop
      perform desk.notify(t.org_id, w.user_id, t.id, 'watched_reply');
    end loop;
  end if;
  if cardinality(new.mentions) > 0 and not t.confidential then
    foreach m in array new.mentions loop
      if m is distinct from new.author_user_id then perform desk.notify(t.org_id, m, t.id, 'mentioned'); end if;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists b_message_after on desk.message;
create trigger b_message_after after insert on desk.message for each row execute function desk.b_message_after();

-- ============================================================ 9. creating a ticket (all channels)
create or replace function desk._attach(p_org uuid, p_ticket bigint, p_message bigint, p_att jsonb, p_kind text, p_user uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_max integer; v_cap integer; v_key text; v_mime text; v_size integer; v_media boolean; n integer := 0; v_existing integer; v_conf boolean;
begin
  if p_att is null or jsonb_typeof(p_att) <> 'array' or jsonb_array_length(p_att) = 0 then return 0; end if;
  if jsonb_array_length(p_att) > 10 then raise exception 'At most 10 files at a time'; end if;
  select coalesce(ty.allow_media, false), t.confidential into v_media, v_conf from desk.ticket t left join desk.ticket_type ty on ty.id = t.type_id and ty.org_id = t.org_id where t.id = p_ticket and t.org_id = p_org;
  if not found then raise exception 'Request not found'; end if;
  select count(*) into v_existing from desk.attachment where ticket_id = p_ticket and message_id is not distinct from p_message;
  for a in select * from jsonb_array_elements(p_att) loop
    v_key := a ->> 'key'; v_mime := lower(a ->> 'mime'); v_size := nullif(a ->> 'size', '')::integer;
    if v_key is null or v_key !~ ('^desk/' || p_org::text || '/[A-Za-z0-9][A-Za-z0-9._/-]{0,250}$') or v_key ~ '\.\.' then raise exception 'That file could not be attached'; end if;
    if v_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'audio/mpeg', 'video/mp4') then
      raise exception 'Only PDF, JPG, PNG, WEBP, DOCX, MP3 and MP4 files can be attached'; end if;
    if v_mime in ('audio/mpeg', 'video/mp4') and not (v_media or p_kind in ('agent', 'email', 'system')) then raise exception 'This kind of request does not take audio or video files'; end if;
    if v_size is null or v_size < 1 then raise exception 'That file is empty'; end if;
    v_max := case when v_media or p_kind in ('agent', 'email', 'system') then 26214400 else 10485760 end;
    if v_size > v_max then raise exception 'That file is too large (10 MB at most; media evidence 25 MB)'; end if;
    v_cap := case when p_kind in ('email', 'system') then 10 else 5 end;
    if v_existing + n >= v_cap then raise exception 'At most 5 files per message'; end if;
    insert into desk.attachment (org_id, ticket_id, message_id, r2_key, name, size, mime, sha256, uploader_kind, uploader_user, field_key, confidential)
    values (p_org, p_ticket, p_message, v_key, left(regexp_replace(coalesce(a ->> 'name', 'file'), '[\r\n\\/"]', '_', 'g'), 200), v_size, v_mime, nullif(a ->> 'sha256', ''), p_kind, p_user, nullif(left(a ->> 'field_key', 40), ''), v_conf);
    delete from desk.upload_note where r2_key = v_key;
    n := n + 1;
  end loop;
  return n;
end $$;

-- p_in: source, type_id, subject, description, kind, priority, answers, anonymous, source_product, source_ref, channel_ref, campus_ref, created_at,
--       requester {name, email, phone, person_ref, kind, verified}, attachments [{key, name, size, mime, sha256, field_key}], tags
create or replace function desk._create_ticket(p_org uuid, p_in jsonb, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := coalesce(p_in -> 'requester', '{}'::jsonb); t desk.ticket; v_src text := coalesce(nullif(p_in ->> 'source', ''), 'web'); v_email text; v_new boolean := true;
        v_name text; v_type bigint;
begin
  if not exists (select 1 from desk.settings where org_id = p_org) then raise exception 'The help desk is not set up'; end if;
  if not desk.subscribed(p_org) or not desk.writable(p_org) then raise exception 'This help desk is not taking requests at the moment'; end if;
  if v_src not in ('web', 'agent', 'email', 'api', 'import') then raise exception 'Unknown channel'; end if;
  v_email := nullif(lower(btrim(r ->> 'email')), '');
  v_name := coalesce(nullif(btrim(r ->> 'name'), ''), case when (p_in ->> 'anonymous')::boolean then 'Anonymous requester' end);
  if v_name is null then raise exception 'Add your name'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'The email does not look right'; end if;
  if exists (select 1 from desk.blocked_requester b where b.org_id = p_org and ((v_email is not null and b.email = v_email) or (b.person_ref is not null and b.person_ref = r ->> 'person_ref'))) then
    raise exception 'This help desk is not taking requests from this sender';
  end if;
  v_type := nullif(p_in ->> 'type_id', '')::bigint;
  if nullif(p_in ->> 'source_ref', '') is not null then
    select * into t from desk.ticket where org_id = p_org and source_product = p_in ->> 'source_product' and source_ref = p_in ->> 'source_ref';
    if t.id is not null then return jsonb_build_object('id', t.id, 'ref', t.ref, 'token', t.public_token, 'created', false); end if;
  end if;
  insert into desk.ticket (org_id, number, subject, description, kind, priority, requester_name, requester_email, requester_phone, source, created_by,
                           type_id, answers, anonymous, source_product, source_ref, requester_person_ref, requester_kind, requester_verified, channel_ref, campus_ref, tags, category_id, created_at)
  values (p_org, 0, left(btrim(p_in ->> 'subject'), 200), left(btrim(p_in ->> 'description'), 8000), coalesce(nullif(p_in ->> 'kind', ''), 'request'), coalesce(nullif(p_in ->> 'priority', ''), 'normal'),
          left(v_name, 150), v_email, left(nullif(btrim(r ->> 'phone'), ''), 20), v_src, p_user, v_type, coalesce(p_in -> 'answers', '{}'::jsonb), coalesce((p_in ->> 'anonymous')::boolean, false),
          nullif(p_in ->> 'source_product', ''), nullif(p_in ->> 'source_ref', ''), left(nullif(btrim(r ->> 'person_ref'), ''), 120), nullif(r ->> 'kind', ''), coalesce((r ->> 'verified')::boolean, false) and v_src in ('api', 'import'),
          left(p_in ->> 'channel_ref', 200), left(p_in ->> 'campus_ref', 100),
          coalesce((select array_agg(distinct left(x, 30)) from jsonb_array_elements_text(coalesce(p_in -> 'tags', '[]'::jsonb)) x), '{}'),
          nullif(p_in ->> 'category_id', '')::bigint, coalesce(nullif(p_in ->> 'created_at', '')::timestamptz, now()))
  returning * into t;
  perform desk._attach(p_org, t.id, null, p_in -> 'attachments', case v_src when 'agent' then 'agent' when 'email' then 'email' else 'requester' end, p_user);
  return jsonb_build_object('id', t.id, 'ref', t.ref, 'token', t.public_token, 'created', v_new);
end $$;

create or replace function desk.create_ticket(p_org uuid, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return desk._create_ticket(p_org, p_in, null);
end $$;

create or replace function desk.import_ticket(p_org uuid, p_source_product text, p_source_ref text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if nullif(btrim(p_source_product), '') is null or nullif(btrim(p_source_ref), '') is null then raise exception 'source_product and source_ref are required'; end if;
  r := desk._create_ticket(p_org, coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('source', 'import', 'source_product', left(btrim(p_source_product), 40), 'source_ref', left(btrim(p_source_ref), 120)), null);
  return jsonb_build_object('ticket_id', (r ->> 'id')::bigint, 'ref', r ->> 'ref', 'public_token', r ->> 'token', 'created', (r ->> 'created')::boolean);
end $$;

-- A desk admin loading rows (CSV or JSON staged by package E's screen). Each row: source_product, source_ref, and the same keys as create_ticket.
create or replace function desk.import_tickets_admin(p_org uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x jsonb; ok integer := 0; dup integer := 0; errs jsonb := '[]'::jsonb; i integer := 0; r jsonb;
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can import requests'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send an array of at most 200 rows'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      r := desk.import_ticket(p_org, x ->> 'source_product', x ->> 'source_ref', x);
      if (r ->> 'created')::boolean then ok := ok + 1; else dup := dup + 1; end if;
    exception when others then
      errs := errs || jsonb_build_array(jsonb_build_object('row', i, 'error', left(sqlerrm, 200)));
    end;
  end loop;
  return jsonb_build_object('created', ok, 'duplicates', dup, 'errors', errs);
end $$;

-- An agent logging a request on behalf of someone (walk-in, phone)
create or replace function desk.log_ticket(p_org uuid, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.can_work(p_org) then raise exception 'You cannot log requests here'; end if;
  return desk._create_ticket(p_org, p_in || jsonb_build_object('source', 'agent'), auth.uid());
end $$;

-- A requester's message arriving through any channel (mail ingest, API, portal): the ticket's reopen window and merge rules apply.
create or replace function desk.add_requester_message(p_ticket bigint, p_body text, p_via text default 'portal', p_channel_ref text default null, p_attachments jsonb default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; v_id bigint;
begin
  select * into t from desk.ticket where id = p_ticket;
  if t.id is null then raise exception 'Request not found'; end if;
  if nullif(btrim(p_body), '') is null or char_length(p_body) > 8000 then raise exception 'Write your message (up to 8,000 characters)'; end if;
  insert into desk.message (org_id, ticket_id, author_kind, author_name, body, internal, via)
  values (t.org_id, t.id, 'requester', t.requester_name, btrim(p_body), false, case when p_via in ('portal', 'email', 'api', 'import') then p_via else 'portal' end) returning id into v_id;
  perform desk._attach(t.org_id, t.id, v_id, p_attachments, case when p_via = 'email' then 'email' else 'requester' end, null);
  return v_id;
end $$;

-- ============================================================ 10. agent actions
create or replace function desk.assign_ticket(p_ticket bigint, p_team bigint, p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  t := desk._agent_ticket(p_ticket);
  if not (desk.has_role(t.org_id, 'team_lead') or t.assignee_id = auth.uid() or t.assignee_id is null) then raise exception 'Only the assignee or a team lead can reassign this'; end if;
  if p_team is not null and not exists (select 1 from desk.team_unit where org_id = t.org_id and id = p_team and active) then raise exception 'That team does not exist'; end if;
  if p_user is not null and not exists (select 1 from desk.agents(t.org_id) a where a.user_id = p_user) then raise exception 'That person is not on the desk'; end if;
  if (p_team is distinct from t.team_id or p_user is distinct from t.assignee_id) and nullif(btrim(p_reason), '') is null and t.assignee_id is not null and t.assignee_id <> auth.uid() then
    raise exception 'Give a reason for the reassignment'; end if;
  update desk.ticket set team_id = p_team, assignee_id = p_user where id = t.id;
  if nullif(btrim(p_reason), '') is not null then
    insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data, reason) values (t.org_id, t.id, 'macro', false, auth.uid(), jsonb_build_object('action', 'reassign'), left(btrim(p_reason), 300));
  end if;
  if p_team is not null and p_user is not null then update desk.team_member set last_assigned_at = now() where team_id = p_team and user_id = p_user; end if;
end $$;

create or replace function desk.claim_ticket(p_ticket bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  t := desk._agent_ticket(p_ticket);
  if t.assignee_id is not null then raise exception 'Someone has already picked this up'; end if;
  if t.team_id is not null and not (desk.has_role(t.org_id, 'team_lead') or exists (select 1 from desk.team_member m where m.team_id = t.team_id and m.user_id = auth.uid())) then
    raise exception 'This is in another team''s queue'; end if;
  update desk.ticket set assignee_id = auth.uid(), status = case when status = 'open' then 'in_progress' else status end where id = t.id and assignee_id is null;
  if not found then raise exception 'Someone has already picked this up'; end if;
  update desk.team_member set last_assigned_at = now() where team_id = t.team_id and user_id = auth.uid();
end $$;

create or replace function desk._post(t desk.ticket, p_body text, p_internal boolean, p_formal boolean, p_mentions uuid[]) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_men uuid[];
begin
  if nullif(btrim(p_body), '') is null then raise exception '%', case when p_internal then 'Write the note' else 'Write the reply' end; end if;
  if char_length(p_body) > 8000 then raise exception 'Keep it under 8,000 characters'; end if;
  if t.merged_into is not null and not p_internal then raise exception 'This request was merged into another one; reply there'; end if;
  select coalesce(array_agg(distinct m), '{}') into v_men from unnest(coalesce(p_mentions, '{}')) m where exists (select 1 from desk.agents(t.org_id) a where a.user_id = m);
  insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, formal, via, mentions)
  values (t.org_id, t.id, 'agent', auth.uid(), left(desk._agent_name(), 150), btrim(p_body), p_internal, p_formal and not p_internal, 'agent', v_men[1:10]) returning id into v_id;
  return v_id;
end $$;

create or replace function desk.agent_reply(p_ticket bigint, p_body text, p_internal boolean default false, p_then text default null, p_formal boolean default false, p_mentions uuid[] default '{}') returns bigint
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; v_id bigint;
begin
  t := desk._agent_ticket(p_ticket);
  if p_then is not null and p_then not in ('open', 'in_progress', 'waiting', 'on_hold', 'resolved', 'closed') then raise exception 'Choose a valid status'; end if;
  v_id := desk._post(t, p_body, coalesce(p_internal, false), coalesce(p_formal, false), p_mentions);
  if p_then is not null and p_then is distinct from (select status from desk.ticket where id = t.id) then update desk.ticket set status = p_then where id = t.id; end if;
  return v_id;
end $$;

create or replace function desk.apply_macro(p_ticket bigint, p_macro bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; m desk.macro; v_org text;
begin
  t := desk._agent_ticket(p_ticket);
  select * into m from desk.macro where id = p_macro and org_id = t.org_id and active and (scope = 'org' or owner_id = auth.uid());
  if m.id is null then raise exception 'Macro not found'; end if;
  select coalesce(s.brand_name, s.display_name) into v_org from desk.settings s where s.org_id = t.org_id;
  if m.reply_body is not null then perform desk._post(t, desk._render(m.reply_body, t, desk._agent_name(), v_org), false, false, '{}'); end if;
  if m.internal_note is not null then perform desk._post(t, desk._render(m.internal_note, t, desk._agent_name(), v_org), true, false, '{}'); end if;
  update desk.ticket set
    status = coalesce(m.set_status, status), priority = coalesce(m.set_priority, priority),
    team_id = coalesce(m.assign_team_id, team_id), assignee_id = case when m.assign_me then auth.uid() else assignee_id end,
    tags = (select coalesce(array_agg(distinct x), '{}') from unnest(tags || m.add_tags) x)
   where id = t.id;
  insert into desk.ticket_event (org_id, ticket_id, kind, public, actor_user, data) values (t.org_id, t.id, 'macro', false, auth.uid(), jsonb_build_object('macro', m.name));
end $$;

create or replace function desk.merge_ticket(p_from bigint, p_into bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare a desk.ticket; b desk.ticket;
begin
  a := desk._agent_ticket(p_from); b := desk._agent_ticket(p_into);
  if a.id = b.id then raise exception 'Choose a different request'; end if;
  if a.org_id <> b.org_id then raise exception 'Request not found'; end if;
  if a.confidential or b.confidential then raise exception 'Confidential cases cannot be merged'; end if;
  if b.merged_into is not null then raise exception 'That request was itself merged into another one'; end if;
  if a.merged_into is not null then raise exception 'This request is already merged'; end if;
  update desk.ticket set merged_into = b.id where id = a.id;
  insert into desk.message (org_id, ticket_id, author_kind, author_user_id, author_name, body, internal, via)
  values (a.org_id, b.id, 'agent', auth.uid(), left(desk._agent_name(), 150), 'Merged request ' || a.ref || ' into this one.' || coalesce(' Reason: ' || nullif(btrim(p_reason), ''), ''), true, 'system'),
         (a.org_id, a.id, 'agent', auth.uid(), left(desk._agent_name(), 150), 'Merged into ' || b.ref || '.' || coalesce(' Reason: ' || nullif(btrim(p_reason), ''), ''), true, 'system');
end $$;

create or replace function desk.link_ticket(p_a bigint, p_b bigint, p_kind text default 'related') returns void
language plpgsql security definer set search_path = '' as $$
declare a desk.ticket; b desk.ticket;
begin
  a := desk._agent_ticket(p_a); b := desk._agent_ticket(p_b);
  if a.org_id <> b.org_id or a.id = b.id then raise exception 'Request not found'; end if;
  if a.confidential <> b.confidential then raise exception 'Confidential cases can only be linked to confidential cases'; end if;
  insert into desk.ticket_link (org_id, a_id, b_id, kind) values (a.org_id, least(a.id, b.id), greatest(a.id, b.id), coalesce(p_kind, 'related')) on conflict do nothing;
end $$;

create or replace function desk.watch_ticket(p_ticket bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  t := desk._agent_ticket(p_ticket);
  if p_on then insert into desk.ticket_watcher (org_id, ticket_id, user_id) values (t.org_id, t.id, auth.uid()) on conflict do nothing;
  else delete from desk.ticket_watcher where ticket_id = t.id and user_id = auth.uid(); end if;
end $$;

-- An agent attaches a file already stored (the app checked the upload and its size).
create or replace function desk.attachment_add(p_ticket bigint, p_message bigint, p_att jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  t := desk._agent_ticket(p_ticket);
  if p_message is not null and not exists (select 1 from desk.message where id = p_message and ticket_id = t.id) then raise exception 'Message not found'; end if;
  return desk._attach(t.org_id, t.id, p_message, jsonb_build_array(p_att), 'agent', auth.uid());
end $$;

-- ============================================================ 11. counts for the queue screens (invoker: row security decides what is counted)
create or replace function desk.queue_counts(p_org uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'all_open',   count(*) filter (where status not in ('resolved', 'closed')),
    'mine',       count(*) filter (where status not in ('resolved', 'closed') and assignee_id = auth.uid()),
    'unassigned', count(*) filter (where status not in ('resolved', 'closed') and assignee_id is null),
    'my_teams',   count(*) filter (where status not in ('resolved', 'closed') and assignee_id is null and team_id in (select m.team_id from desk.team_member m where m.user_id = auth.uid())),
    'replied',    count(*) filter (where status not in ('resolved', 'closed') and needs_attention),
    'waiting',    count(*) filter (where status = 'waiting'),
    'on_hold',    count(*) filter (where status = 'on_hold'),
    'overdue',    count(*) filter (where status not in ('resolved', 'closed') and ((first_response_at is null and respond_by < now()) or resolve_by < now())),
    'resolved_recent', count(*) filter (where status in ('resolved', 'closed') and coalesce(resolved_at, closed_at) > now() - interval '2 days'))
  from desk.ticket
  where org_id = p_org and merged_into is null and (status not in ('resolved', 'closed') or coalesce(resolved_at, closed_at) > now() - interval '2 days')
$$;

create or replace function desk.team_counts(p_org uuid) returns table (team_id bigint, name text, open_count bigint, unassigned bigint, overdue bigint, replied bigint)
language sql stable set search_path = '' as $$
  select u.id, u.name,
    count(t.id) filter (where t.id is not null),
    count(t.id) filter (where t.assignee_id is null),
    count(t.id) filter (where (t.first_response_at is null and t.respond_by < now()) or t.resolve_by < now()),
    count(t.id) filter (where t.needs_attention)
  from desk.team_unit u
  left join desk.ticket t on t.org_id = u.org_id and t.team_id = u.id and t.status not in ('resolved', 'closed') and t.merged_into is null
  where u.org_id = p_org and u.active
  group by u.id, u.name order by u.name
$$;

-- ============================================================ 12. starter request types (called by an admin; students and staff)
create or replace function desk.install_starter(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare spec jsonb; ty jsonb; f jsonb; v_form bigint; v_team bigint; v_type bigint; n_t integer := 0; n_ty integer := 0; tn text; i integer;
  teams text[] := array['Registrar office', 'Accounts and fees', 'Examination cell', 'Hostel office', 'Transport office', 'Student welfare', 'HR desk', 'Finance desk', 'IT desk', 'Facilities and maintenance', 'Admin office'];
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can install the starter set'; end if;
  if not exists (select 1 from desk.settings where org_id = p_org) then raise exception 'Set up the help desk first'; end if;
  foreach tn in array teams loop
    insert into desk.team_unit (org_id, name, department) values (p_org, tn, tn) on conflict (org_id, name) do nothing;
    if found then n_t := n_t + 1; end if;
  end loop;
  spec := $j$[
   {"name":"Certificate or letter request","kind":"request","audience":"student","team":"Registrar office","desc":"Bonafide, transfer, character, mark sheet copy and similar.","fields":[
      {"key":"document","label":"Which document","kind":"select","required":true,"options":["Bonafide certificate","Transfer certificate","Character certificate","Mark sheet copy","Other"]},
      {"key":"student_id","label":"Student ID or roll number","kind":"student_ref","required":true},
      {"key":"purpose","label":"Purpose","kind":"text","required":false}]},
   {"name":"Fee query","kind":"request","audience":"student","team":"Accounts and fees","desc":"Receipts, dues, refunds and payment problems.","fields":[
      {"key":"student_id","label":"Student ID or roll number","kind":"student_ref","required":true},
      {"key":"topic","label":"About","kind":"select","required":true,"options":["Receipt","Amount due","Refund","Payment failed","Scholarship","Other"]},
      {"key":"paid_on","label":"Date of payment (if any)","kind":"date","required":false}]},
   {"name":"Exam query","kind":"request","audience":"student","team":"Examination cell","desc":"Hall ticket, results, re-evaluation and exam schedule.","fields":[
      {"key":"student_id","label":"Student ID or roll number","kind":"student_ref","required":true},
      {"key":"exam","label":"Exam","kind":"text","required":true},
      {"key":"subject_code","label":"Subject","kind":"text","required":false}]},
   {"name":"Hostel request","kind":"request","audience":"student","team":"Hostel office","desc":"Room, mess, maintenance in the hostel, leave of absence.","fields":[
      {"key":"student_id","label":"Student ID or roll number","kind":"student_ref","required":true},
      {"key":"block","label":"Hostel and room","kind":"text","required":false}]},
   {"name":"Transport request","kind":"request","audience":"student","team":"Transport office","desc":"Bus pass, route change, timing.","fields":[
      {"key":"student_id","label":"Student ID or roll number","kind":"student_ref","required":true},
      {"key":"route","label":"Route or stop","kind":"text","required":false}]},
   {"name":"Complaint","kind":"complaint","audience":"anyone","team":"Student welfare","desc":"Something went wrong and you want it looked into.","media":true,"fields":[
      {"key":"student_id","label":"Student ID or roll number (if a student)","kind":"student_ref","required":false}]},
   {"name":"HR query","kind":"request","audience":"staff","team":"HR desk","desc":"Leave, payroll, payslips, service records.","fields":[
      {"key":"employee_id","label":"Employee ID","kind":"text","required":false},
      {"key":"topic","label":"About","kind":"select","required":true,"options":["Leave","Salary or payslip","Provident fund or tax","Service record","Other"]}]},
   {"name":"Staff letter or ID card","kind":"request","audience":"staff","team":"HR desk","desc":"Experience or salary letter, ID card, visiting card.","fields":[
      {"key":"employee_id","label":"Employee ID","kind":"text","required":false},
      {"key":"what","label":"What do you need","kind":"select","required":true,"options":["Experience letter","Salary certificate","ID card","Visiting card","Other"]}]},
   {"name":"Reimbursement or vendor query","kind":"request","audience":"staff","team":"Finance desk","desc":"Claims, advances, vendor payments, purchase orders.","fields":[
      {"key":"reference","label":"Claim, bill or order number","kind":"text","required":false},
      {"key":"amount","label":"Amount (INR)","kind":"number","required":false}]},
   {"name":"IT support","kind":"incident","audience":"staff","team":"IT desk","desc":"Computer, network, email, software and account problems.","fields":[
      {"key":"where","label":"Where are you","kind":"text","required":false},
      {"key":"impact","label":"How much does it stop your work","kind":"select","required":true,"options":["Cannot work at all","Work is slow","Minor inconvenience"]}]},
   {"name":"Facilities and maintenance","kind":"incident","audience":"staff","team":"Facilities and maintenance","desc":"Repairs, cleaning, electrical, furniture, room booking.","fields":[
      {"key":"location","label":"Building and room","kind":"text","required":true}]},
   {"name":"Admin request","kind":"request","audience":"staff","team":"Admin office","desc":"Stationery, travel, permissions, general administration.","fields":[
      {"key":"department","label":"Department","kind":"text","required":false}]},
   {"name":"Staff grievance","kind":"grievance","audience":"staff","team":"HR desk","desc":"A formal complaint about work, pay or conduct.","anon":true,"fields":[
      {"key":"employee_id","label":"Employee ID","kind":"text","required":false}]}
  ]$j$::jsonb;
  for ty in select * from jsonb_array_elements(spec) loop
    select id into v_team from desk.team_unit where org_id = p_org and name = ty ->> 'team';
    v_form := null;
    if jsonb_array_length(ty -> 'fields') > 0 then
      insert into desk.form (org_id, name) values (p_org, (ty ->> 'name') || ' form') on conflict (org_id, name) do nothing;
      select id into v_form from desk.form where org_id = p_org and name = (ty ->> 'name') || ' form';
      i := 0;
      for f in select * from jsonb_array_elements(ty -> 'fields') loop
        i := i + 10;
        insert into desk.form_field (org_id, form_id, key, label, kind, required, options, sort)
        values (p_org, v_form, f ->> 'key', f ->> 'label', f ->> 'kind', coalesce((f ->> 'required')::boolean, false), coalesce(f -> 'options', '[]'::jsonb), i) on conflict (form_id, key) do nothing;
      end loop;
    end if;
    insert into desk.ticket_type (org_id, name, kind, description, audience, anonymous_allowed, allow_media, form_id, default_team_id)
    values (p_org, ty ->> 'name', ty ->> 'kind', ty ->> 'desc', ty ->> 'audience', coalesce((ty ->> 'anon')::boolean, false), coalesce((ty ->> 'media')::boolean, false), v_form, v_team)
    on conflict (org_id, name) do nothing;
    if found then n_ty := n_ty + 1; end if;
  end loop;
  return jsonb_build_object('teams', n_t, 'types', n_ty);
end $$;

-- ============================================================ 13. file store bookkeeping (agent side)
-- Remember an upload link that was handed out; one that no attachment row uses after 24 hours is swept.
create or replace function desk.note_upload(p_org uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.can_work(p_org) then return; end if;
  if p_key !~ ('^desk/' || p_org::text || '/') then return; end if;
  insert into desk.upload_note (r2_key, org_id) values (p_key, p_org) on conflict do nothing;
end $$;

create or replace function desk.queue_file_delete(p_org uuid, p_key text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.can_work(p_org) then return; end if;
  if p_key !~ ('^desk/' || p_org::text || '/') then return; end if;
  insert into desk.file_purge (org_id, r2_key, last_error) values (p_org, p_key, left(p_error, 200)) on conflict (r2_key) do update set last_error = excluded.last_error;
end $$;

create or replace function desk.pending_purge(p_org uuid, p_limit integer default 20) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then return '{}'; end if;
  insert into desk.file_purge (org_id, r2_key)
  select n.org_id, n.r2_key from desk.upload_note n
   where n.org_id = p_org and n.created_at < now() - interval '24 hours' and not exists (select 1 from desk.attachment a where a.r2_key = n.r2_key)
  on conflict do nothing;
  delete from desk.upload_note n where n.org_id = p_org and n.created_at < now() - interval '24 hours';
  return coalesce((select array_agg(r2_key) from (select r2_key from desk.file_purge where org_id = p_org and next_try <= now() and attempts < 8 order by created_at limit least(greatest(p_limit, 1), 50)) s), '{}');
end $$;

create or replace function desk.ack_purge(p_org uuid, p_done text[], p_failed text[], p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then return; end if;
  delete from desk.file_purge where org_id = p_org and r2_key = any (coalesce(p_done, '{}'));
  update desk.file_purge set attempts = attempts + 1, last_error = left(p_error, 200), next_try = now() + make_interval(mins => 5 * (attempts + 1) * (attempts + 1))
   where org_id = p_org and r2_key = any (coalesce(p_failed, '{}'));
end $$;

create or replace function desk.storage_used(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when desk.has_role(p_org, 'desk_admin') then coalesce((select sum(size) from desk.attachment where org_id = p_org), 0)::bigint end
$$;

-- counters for public pages and the requester API; true = allowed
create or replace function desk.rate_hit(p_scope text, p_limit integer, p_window integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b bigint := floor(extract(epoch from now()) / greatest(p_window, 1))::bigint; v integer;
begin
  insert into desk.rate_hit (scope, bucket, n) values (left(p_scope, 120), b, 1) on conflict (scope, bucket) do update set n = desk.rate_hit.n + 1 returning n into v;
  if random() < 0.02 then delete from desk.rate_hit where bucket < b - 2 and scope = left(p_scope, 120); end if;
  return v <= p_limit;
end $$;

-- ============================================================ 14. row security
alter table desk.form             enable row level security;
alter table desk.form_field       enable row level security;
alter table desk.team_unit        enable row level security;
alter table desk.team_member      enable row level security;
alter table desk.ticket_type      enable row level security;
alter table desk.assign_rule      enable row level security;
alter table desk.canned           enable row level security;
alter table desk.macro            enable row level security;
alter table desk.blocked_requester enable row level security;
alter table desk.ticket_event     enable row level security;
alter table desk.ticket_link      enable row level security;
alter table desk.ticket_watcher   enable row level security;
alter table desk.attachment       enable row level security;
alter table desk.ref_log          enable row level security;
alter table desk.anon_link        enable row level security;
alter table desk.file_purge       enable row level security;
alter table desk.upload_note      enable row level security;
alter table desk.rate_hit         enable row level security;

-- configuration: everyone on the desk reads, desk admins change
do $p$
declare t text;
begin
  foreach t in array array['form', 'form_field', 'team_unit', 'team_member', 'ticket_type', 'assign_rule', 'blocked_requester'] loop
    execute format('drop policy if exists %1$s_read on desk.%1$s', t);
    execute format('create policy %1$s_read on desk.%1$s for select to authenticated using (desk.has_role(org_id, ''viewer''))', t);
    execute format('drop policy if exists %1$s_write on desk.%1$s', t);
    execute format('create policy %1$s_write on desk.%1$s for all to authenticated using (desk.has_role(org_id, ''desk_admin'')) with check (desk.has_role(org_id, ''desk_admin''))', t);
  end loop;
end $p$;
-- team leads may keep their own team's members
drop policy if exists team_member_lead on desk.team_member;
create policy team_member_lead on desk.team_member for all to authenticated
  using (exists (select 1 from desk.team_unit u where u.id = team_member.team_id and u.lead_user = auth.uid() and desk.has_role(team_member.org_id, 'team_lead')))
  with check (exists (select 1 from desk.team_unit u where u.id = team_member.team_id and u.lead_user = auth.uid() and desk.has_role(team_member.org_id, 'team_lead')));

drop policy if exists canned_read on desk.canned;
create policy canned_read on desk.canned for select to authenticated
  using (desk.can_work(org_id) and (scope = 'org' or owner_id = auth.uid() or (scope = 'team' and exists (select 1 from desk.team_member m where m.team_id = canned.team_id and m.user_id = auth.uid())) or desk.has_role(org_id, 'desk_admin')));
drop policy if exists canned_write on desk.canned;
create policy canned_write on desk.canned for all to authenticated
  using (desk.has_role(org_id, 'desk_admin') or (scope = 'personal' and owner_id = auth.uid() and desk.can_work(org_id)) or (scope = 'team' and desk.has_role(org_id, 'team_lead')))
  with check (desk.has_role(org_id, 'desk_admin') or (scope = 'personal' and owner_id = auth.uid() and desk.can_work(org_id)) or (scope = 'team' and desk.has_role(org_id, 'team_lead')));
drop policy if exists macro_read on desk.macro;
create policy macro_read on desk.macro for select to authenticated using (desk.can_work(org_id) and (scope = 'org' or owner_id = auth.uid() or desk.has_role(org_id, 'desk_admin')));
drop policy if exists macro_write on desk.macro;
create policy macro_write on desk.macro for all to authenticated
  using (desk.has_role(org_id, 'desk_admin') or (scope = 'personal' and owner_id = auth.uid() and desk.can_work(org_id)))
  with check (desk.has_role(org_id, 'desk_admin') or (scope = 'personal' and owner_id = auth.uid() and desk.can_work(org_id)));

-- categories: everyone on the desk reads, desk admins change (0058 allowed any role to read; writes stay admin-only)
drop policy if exists category_read on desk.category;
create policy category_read on desk.category for select to authenticated using (desk.has_role(org_id, 'viewer'));
drop policy if exists category_write on desk.category;
create policy category_write on desk.category for all to authenticated using (desk.has_role(org_id, 'desk_admin')) with check (desk.has_role(org_id, 'desk_admin'));

-- tickets and everything that hangs off one go through desk.can_see_ticket (package D replaces that function)
drop policy if exists ticket_read on desk.ticket;
create policy ticket_read on desk.ticket for select to authenticated using (desk.can_see_ticket(org_id, confidential, team_id, assignee_id, id));
drop policy if exists ticket_update on desk.ticket;
create policy ticket_update on desk.ticket for update to authenticated
  using (desk.can_work(org_id) and desk.can_see_ticket(org_id, confidential, team_id, assignee_id, id))
  with check (desk.can_work(org_id));

drop policy if exists message_read on desk.message;
create policy message_read on desk.message for select to authenticated using (
  (not internal or desk.can_work(org_id))
  and exists (select 1 from desk.ticket t where t.id = message.ticket_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)));
drop policy if exists message_write on desk.message;
create policy message_write on desk.message for insert to authenticated with check (
  desk.can_work(org_id) and author_kind = 'agent' and author_user_id = auth.uid()
  and exists (select 1 from desk.ticket t where t.id = message.ticket_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)));

drop policy if exists ticket_event_read on desk.ticket_event;
create policy ticket_event_read on desk.ticket_event for select to authenticated using (
  exists (select 1 from desk.ticket t where t.id = ticket_event.ticket_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)));
drop policy if exists ticket_link_read on desk.ticket_link;
create policy ticket_link_read on desk.ticket_link for select to authenticated using (
  exists (select 1 from desk.ticket t where t.id = ticket_link.a_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id))
  and exists (select 1 from desk.ticket t where t.id = ticket_link.b_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)));
drop policy if exists ticket_watcher_read on desk.ticket_watcher;
create policy ticket_watcher_read on desk.ticket_watcher for select to authenticated using (
  user_id = auth.uid() and exists (select 1 from desk.ticket t where t.id = ticket_watcher.ticket_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)));
drop policy if exists attachment_read on desk.attachment;
create policy attachment_read on desk.attachment for select to authenticated using (
  exists (select 1 from desk.ticket t where t.id = attachment.ticket_id and desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id))
  and (attachment.message_id is null or exists (select 1 from desk.message m where m.id = attachment.message_id and (not m.internal or desk.can_work(m.org_id)))));
-- ref_log, anon_link, file_purge, upload_note, rate_hit: no policies = closed to users (server functions only)

-- ============================================================ 15. grants
grant select, insert, update, delete on desk.form, desk.form_field, desk.team_unit, desk.team_member, desk.ticket_type, desk.assign_rule,
  desk.canned, desk.macro, desk.blocked_requester to authenticated, service_role;
grant select on desk.ticket_event, desk.ticket_link, desk.ticket_watcher, desk.attachment to authenticated;
grant select, insert, update, delete on desk.ticket_event, desk.ticket_link, desk.ticket_watcher, desk.attachment, desk.anon_link to service_role;
grant select, insert, update, delete on desk.ref_log, desk.file_purge, desk.upload_note, desk.rate_hit to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

-- functions: internal helpers closed; agent RPCs for signed-in staff; entry points for the server only
revoke execute on all functions in schema desk from public, anon;
revoke execute on function desk._luhn(text), desk._ref_prefix(uuid), desk._next_ref(uuid, timestamptz, bigint), desk._auto_assign(desk.ticket),
  desk._agent_ticket(bigint), desk._agent_name(), desk._render(text, desk.ticket, text, text), desk._attach(uuid, bigint, bigint, jsonb, text, uuid),
  desk._create_ticket(uuid, jsonb, uuid), desk._post(desk.ticket, text, boolean, boolean, uuid[]),
  desk.b_settings_ref(), desk.b_ticket_core(), desk.b_ticket_events(), desk.a_message_window(), desk.b_message_after(), desk.ref_log_append_only()
  from authenticated;
revoke execute on function desk.create_ticket(uuid, jsonb), desk.import_ticket(uuid, text, text, jsonb), desk.add_requester_message(bigint, text, text, text, jsonb),
  desk.rate_hit(text, integer, integer) from authenticated;
grant execute on function desk.create_ticket(uuid, jsonb), desk.import_ticket(uuid, text, text, jsonb), desk.add_requester_message(bigint, text, text, text, jsonb),
  desk.rate_hit(text, integer, integer), desk._create_ticket(uuid, jsonb, uuid), desk._agent_ticket(bigint) to service_role;
grant execute on function desk.ref_normalize(text), desk.validate_answers(bigint, jsonb, boolean), desk.expected_by(desk.ticket), desk._public_stages(bigint),
  desk.log_ticket(uuid, jsonb), desk.import_tickets_admin(uuid, jsonb), desk.assign_ticket(bigint, bigint, uuid, text), desk.claim_ticket(bigint),
  desk.agent_reply(bigint, text, boolean, text, boolean, uuid[]), desk.apply_macro(bigint, bigint), desk.merge_ticket(bigint, bigint, text),
  desk.link_ticket(bigint, bigint, text), desk.watch_ticket(bigint, boolean), desk.attachment_add(bigint, bigint, jsonb),
  desk.queue_counts(uuid), desk.team_counts(uuid), desk.install_starter(uuid), desk.note_upload(uuid, text), desk.queue_file_delete(uuid, text, text),
  desk.pending_purge(uuid, integer), desk.ack_purge(uuid, text[], text[], text), desk.storage_used(uuid) to authenticated, service_role;
grant execute on function desk._luhn(text), desk._render(text, desk.ticket, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
