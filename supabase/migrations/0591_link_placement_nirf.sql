-- 0591 Product links (LINK-D, part 2): campustwin_placement_nirf.
-- Placement's outbound contract plc.nirf_outcomes(org, year) and plc.naac_52(org, year) (0409/0443, "the service role is the
-- outbound contract other products call") feeds CampusTwin's Accreditation page: NIRF graduation outcomes (placed, higher
-- studies, median salary) and NAAC 5.2.1 / 5.2.2 / 5.2.3 counts, shown "from Placement" instead of "-".
--   public.accreditation_placement_ctx()  for the signed-in CampusTwin reader of accreditation: is the link on, and which
--                                         Placement organisation(s) of the same account to ask. The CampusTwin server then
--                                         calls the two Placement functions with the service role and shows COUNTS ONLY
--                                         (student names stay in Placement; Placement logs each service read).
-- Off (or Placement not in the account) = null placement data, the page shows "-" as before.

begin;

select core.link_register('campustwin_placement_nirf', 'campustwin', 'placement', 'Placement figures in NIRF and NAAC',
  'CampusTwin''s Accreditation page takes graduation outcomes (placed, higher studies, median salary) and NAAC 5.2 counts from Eternity Placement instead of manual entry. Only counts cross over; student lists stay in Placement.',
  '{}'::jsonb, 30::smallint);

create or replace function public.accreditation_placement_ctx() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_acc uuid; v_now date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_school is null or not coalesce(app.reads_accreditation(), false) or not coalesce(public.is_higher_ed(v_school), false) then return null; end if;
  v_acc := core.account_of_school(v_school);
  if v_acc is null or not core.link_on(v_acc, 'campustwin_placement_nirf') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true,
    'orgs', coalesce((select jsonb_agg(x) from core.account_orgs(v_acc, 'placement') x), '[]'::jsonb),
    -- the graduating batch: this calendar year from June, the year before until then
    'year', extract(year from v_now)::int - case when extract(month from v_now) >= 6 then 0 else 1 end);
end $$;
revoke all on function public.accreditation_placement_ctx() from public, anon;
grant execute on function public.accreditation_placement_ctx() to authenticated;

commit;
notify pgrst, 'reload schema';
