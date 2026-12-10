-- =============================================================================
-- 0979: the IT coordinator sees CampusTwin's payment gateways (technical view only) (owner, 10 Dec 2026).
-- The coordinator may read the gateway list (provider, mode, which is on, whether keys are saved, public settings such as
-- the Razorpay key id) and run "Test connection" (the app reads the keys with the service role after checking). Keys stay
-- with the finance person: a gateway's keys decide which account the money goes to, so changing them is a payout change.
-- Payment orders, amounts, the payee/bank profile and refunds stay closed (unchanged policies).
-- public.it_gateways() -> rows for the IT page. Self-test: scripts/test-0979.sql. Idempotent.
-- =============================================================================
begin;

create or replace function public.it_gateways() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(app.is_it_coordinator(), false) or coalesce(app.owns_payments(), false)) then
    return jsonb_build_object('error', 'Only the IT coordinator or the finance person can see this.');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'provider', g.provider, 'label', g.label, 'mode', g.mode, 'active', g.active,
             'keys_saved', g.secret_id is not null, 'key_id', g.config ->> 'key_id', 'updated_at', g.updated_at) order by g.active desc, g.id)
      from fees.payment_gateway g where g.school_id = public.current_school_id()), '[]'::jsonb));
end $$;
revoke all on function public.it_gateways() from public, anon;
grant execute on function public.it_gateways() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
