do $$ begin
  if exists (select 1 from public.payment_profile where pan_last4 is not null or bank_last4 is not null or bank_ifsc is not null or bank_holder is not null or expected_monthly is not null or secret_id is not null) then raise exception 'bank/PAN data left'; end if;
  if exists (select 1 from vault.secrets where name like 'payprof:%') then raise exception 'vault secret left'; end if;
  if position('vault' in pg_get_functiondef('public.save_payment_profile(jsonb,text,text)'::regprocedure)) > 0 then raise exception 'save still writes the vault'; end if;
  raise notice 'payment profile keeps no bank/PAN: OK';
end $$;
