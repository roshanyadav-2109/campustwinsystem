-- 1101 Eternity Alumni: how an alumnus can help (27 December 2026).
-- A verified alumnus ticks what they are willing to do (talk, take interns, ...). The alumni office sees the list. Other alumni do not.
-- No contact details travel with the list; the office opens the record as before. The table gives signed-in people no rights of its own.

create table if not exists alum.help_offer (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation (id) on delete cascade,
  member_id  bigint not null references alum.member (id) on delete cascade,
  kinds      text[] not null check (cardinality(kinds) between 0 and 12
               and kinds <@ array['talk', 'intern', 'hire', 'project', 'visit', 'judge', 'fund', 'chapter']::text[]),
  note       text check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  unique (org_id, member_id)
);
create index if not exists alum_help_offer_kinds on alum.help_offer using gin (kinds);
alter table alum.help_offer enable row level security;
drop policy if exists device_block on alum.help_offer;
create policy device_block on alum.help_offer as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
revoke all on alum.help_offer from public, anon, authenticated;
grant all on alum.help_offer to service_role;
drop trigger if exists audit_change on alum.help_offer;
create trigger audit_change after insert or update or delete on alum.help_offer for each row execute function alum.audit_change();

create or replace function alum.help_mine(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org);
begin
  if v_me is null then raise exception 'Only a verified alumnus can do this' using errcode = '42501'; end if;
  return coalesce((select jsonb_build_object('kinds', h.kinds, 'note', h.note) from alum.help_offer h where h.org_id = p_org and h.member_id = v_me),
                  jsonb_build_object('kinds', '[]'::jsonb, 'note', null));
end $$;

-- Nothing ticked is kept as an empty list: the alumnus has withdrawn, and drops off the office list.
create or replace function alum.help_save(p_org uuid, p_kinds text[], p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v_kinds text[];
begin
  if v_me is null then raise exception 'Only a verified alumnus can do this' using errcode = '42501'; end if;
  if not alum.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct k), '{}') into v_kinds from unnest(coalesce(p_kinds, '{}')) k where k is not null;
  insert into alum.help_offer (org_id, member_id, kinds, note)
  values (p_org, v_me, v_kinds, case when cardinality(v_kinds) > 0 then nullif(left(btrim(p_note), 500), '') end)
  on conflict (org_id, member_id) do update set kinds = excluded.kinds, note = excluded.note, updated_at = now();
end $$;

-- The alumni office only. Counts per kind come with the list so the page needs one call.
create or replace function alum.help_list(p_org uuid, p_kind text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(alum.has_role(p_org, 'office_admin'), false) then raise exception 'Only the alumni office can see this' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(k, n) from (
        select u.k, count(*) n from alum.help_offer h join alum.member m on m.org_id = h.org_id and m.id = h.member_id
          cross join lateral unnest(h.kinds) u(k)
         where h.org_id = p_org and m.status = 'verified' and m.merged_into is null and m.erased_at is null group by u.k) c), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(x.j order by x.at desc) from (
        select h.updated_at at, jsonb_build_object('member', m.id, 'name', m.full_name, 'batch', m.batch_year, 'programme', m.programme,
                 'job', m.job_title, 'company', m.company, 'city', m.city, 'kinds', h.kinds, 'note', h.note) j
          from alum.help_offer h join alum.member m on m.org_id = h.org_id and m.id = h.member_id
         where h.org_id = p_org and cardinality(h.kinds) > 0 and (p_kind is null or p_kind = any (h.kinds))
           and m.status = 'verified' and m.merged_into is null and m.erased_at is null
         order by h.updated_at desc limit 500) x), '[]'::jsonb));
end $$;

revoke all on function alum.help_mine(uuid), alum.help_save(uuid, text[], text), alum.help_list(uuid, text) from public, anon;
grant execute on function alum.help_mine(uuid), alum.help_save(uuid, text[], text), alum.help_list(uuid, text) to authenticated;

notify pgrst, 'reload schema';
