-- 1104 Eternity Placement: the company's feedback on a drive (27 December 2026).
-- The recruiter writes it in their own portal (or the placement cell types in what the company said). The cell and that company's
-- recruiters read it. Students never do. No student is named: it is about the batch.

create table if not exists plc.drive_feedback (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation (id) on delete cascade,
  drive_id    bigint not null references plc.drive (id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  strengths   text check (char_length(strengths) <= 2000),
  gaps        text check (char_length(gaps) <= 2000),
  from_company boolean not null,
  written_by  uuid,
  updated_at  timestamptz not null default now(),
  unique (org_id, drive_id)
);
alter table plc.drive_feedback enable row level security;
drop policy if exists device_block on plc.drive_feedback;
create policy device_block on plc.drive_feedback as restrictive for all using ((select app.not_device())) with check ((select app.not_device()));
revoke all on plc.drive_feedback from public, anon, authenticated;
grant all on plc.drive_feedback to service_role;
drop trigger if exists audit_change on plc.drive_feedback;
create trigger audit_change after insert or update or delete on plc.drive_feedback for each row execute function plc.audit_change();

create or replace function plc.drive_feedback_get(p_org uuid, p_drive bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_company bigint;
begin
  select company_id into v_company from plc.drive where org_id = p_org and id = p_drive;
  if v_company is null or not coalesce(plc._rec_drive_ok(p_org, p_drive) or plc._c_company_ok(p_org, v_company), false) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return (select jsonb_build_object('rating', f.rating, 'strengths', f.strengths, 'gaps', f.gaps, 'from_company', f.from_company,
                   'on', (f.updated_at at time zone 'Asia/Kolkata')::date)
            from plc.drive_feedback f where f.org_id = p_org and f.drive_id = p_drive);
end $$;

-- The company's recruiter for a drive opened to them, or the TPO head / a coordinator for that company.
-- What the company wrote itself cannot be rewritten by the placement cell.
create or replace function plc.drive_feedback_save(p_org uuid, p_drive bigint, p_rating integer, p_strengths text, p_gaps text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_company bigint; v_rec boolean := coalesce(plc._rec_drive_ok(p_org, p_drive), false);
begin
  select company_id into v_company from plc.drive where org_id = p_org and id = p_drive;
  if v_company is null or not (v_rec or coalesce(plc._c_company_write(p_org, v_company), false)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform plc._d_writable(p_org);
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Give a rating from 1 to 5' using errcode = '22023'; end if;
  if not v_rec and exists (select 1 from plc.drive_feedback where org_id = p_org and drive_id = p_drive and from_company) then
    raise exception 'The company wrote this feedback itself; it cannot be changed here' using errcode = '22023';
  end if;
  insert into plc.drive_feedback (org_id, drive_id, rating, strengths, gaps, from_company, written_by)
  values (p_org, p_drive, p_rating, nullif(left(btrim(p_strengths), 2000), ''), nullif(left(btrim(p_gaps), 2000), ''), v_rec, auth.uid())
  on conflict (org_id, drive_id) do update set rating = excluded.rating, strengths = excluded.strengths, gaps = excluded.gaps,
    from_company = excluded.from_company, written_by = excluded.written_by, updated_at = now();
end $$;

revoke all on function plc.drive_feedback_get(uuid, bigint), plc.drive_feedback_save(uuid, bigint, integer, text, text) from public, anon;
grant execute on function plc.drive_feedback_get(uuid, bigint), plc.drive_feedback_save(uuid, bigint, integer, text, text) to authenticated;

notify pgrst, 'reload schema';
