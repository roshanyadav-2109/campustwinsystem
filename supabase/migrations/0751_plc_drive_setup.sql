-- 0751 Eternity Placement: set up a drive on one page (2 Dec 2026). No new rules and no new rights.
-- plc.drive_setup saves a drive, its first job, the job's eligibility and the drive's rounds in one transaction, each through the
-- existing checked function (drive_save, job_save, eligibility_save, round_save). If any part is refused, nothing is saved.
-- SECURITY INVOKER: it can do only what the signed-in person could do on the separate pages.

create or replace function plc.drive_setup(p_org uuid, p_company bigint, p_drive jsonb, p_job jsonb, p_rules jsonb, p_rounds jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_drive bigint; v_job bigint; v_r jsonb; v_n int := 0;
begin
  if p_rounds is not null and (jsonb_typeof(p_rounds) <> 'array' or jsonb_array_length(p_rounds) > 10) then
    raise exception 'Up to 10 rounds at a time' using errcode = '22023'; end if;
  v_drive := plc.drive_save(p_org, null, p_company, coalesce(p_drive, '{}'::jsonb));
  if p_job is not null and char_length(btrim(coalesce(p_job ->> 'title', ''))) > 0 then
    v_job := plc.job_save(p_org, null, p_company, p_job || jsonb_build_object('drive_id', v_drive::text));
    if p_rules is not null and p_rules <> '{}'::jsonb then perform plc.eligibility_save(v_job, p_rules); end if;
  end if;
  for v_r in select x from jsonb_array_elements(coalesce(p_rounds, '[]'::jsonb)) x loop
    perform plc.round_save(v_drive, null, v_r);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('drive', v_drive, 'job', v_job, 'rounds', v_n);
end $$;

revoke all on function plc.drive_setup(uuid, bigint, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function plc.drive_setup(uuid, bigint, jsonb, jsonb, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
