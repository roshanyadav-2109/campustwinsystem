-- 1076: name the institution's real bank account (books set-up, Banking, payment gateways). Only the last 4 digits of the
-- account number are kept. The ready chart's untouched "Main bank account" is renamed instead of making a second account.
-- Safe to run twice.
alter table fin.account
  add column if not exists bank_name text check (bank_name is null or char_length(bank_name) <= 60),
  add column if not exists bank_kind text check (bank_kind is null or bank_kind in ('current', 'savings')),
  add column if not exists bank_last4 text check (bank_last4 is null or bank_last4 ~ '^[0-9]{4}$');

-- p_account: give these details to that bank ledger account (naming it). p_gateway: also settle that gateway into it.
create or replace function fin.bank_ledger_save(p_org uuid, p_bank text, p_kind text, p_last4 text, p_ifsc text default null,
                                                p_account bigint default null, p_gateway bigint default null, p_format text default 'generic')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_bank text := btrim(coalesce(p_bank, '')); v_ifsc text := nullif(upper(btrim(coalesce(p_ifsc, ''))), '');
        v_name text; v_id bigint; v_code text; v_parent bigint; v_appr bigint; g fin.gateway_setting; i int;
        v_pay text := case when p_format in ('hdfc', 'icici', 'sbi', 'axis', 'kotak') then p_format else 'generic' end;
        v_stmt text := case when p_format ~ '^[a-z0-9_]{2,20}$' then p_format else 'generic' end;
begin
  if auth.uid() is null or not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, 'accountant')) then
    raise exception 'Only the account owner, a Finance Head or an accountant can add a bank account';
  end if;
  if p_gateway is not null and not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can change payment gateways'; end if;
  if char_length(v_bank) not between 2 and 60 then raise exception 'Choose the bank'; end if;
  if p_kind is null or p_kind not in ('current', 'savings') then raise exception 'Choose current or savings'; end if;
  if coalesce(p_last4, '') !~ '^[0-9]{4}$' then raise exception 'Enter the last 4 digits of the account number'; end if;
  if v_ifsc is not null and v_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'IFSC is 11 characters: 4 letters, 0, then 6 letters or digits'; end if;
  v_name := v_bank || ' ' || initcap(p_kind) || ' ••' || p_last4;
  perform pg_advisory_xact_lock(hashtextextended('fin.bank_ledger:' || p_org, 0));

  if p_account is not null then
    select a.id into v_id from fin.account a where a.org_id = p_org and a.id = p_account and a.account_type = 'bank' and a.active and not a.is_group;
    if v_id is null then raise exception 'Choose an active bank account'; end if;
  else
    select a.id into v_id from fin.account a where a.org_id = p_org and a.account_type = 'bank' and a.active and not a.is_group
       and a.bank_name = v_bank and a.bank_kind = p_kind and a.bank_last4 = p_last4 order by a.id limit 1;
    if v_id is null then
      select a.id into v_id from fin.account a where a.org_id = p_org and a.account_type = 'bank' and a.active and not a.is_group
         and a.name = 'Main bank account' and not exists (select 1 from fin.gl_entry e where e.org_id = p_org and e.account_id = a.id)
       order by a.code limit 1;
    end if;
  end if;

  if v_id is null then
    select id into v_parent from fin.account where org_id = p_org and code = '1120' and is_group;
    for i in 1122 .. 1199 loop
      if not exists (select 1 from fin.account where org_id = p_org and code = i::text) then v_code := i::text; exit; end if;
    end loop;
    if v_code is null then raise exception 'No free account code under Bank accounts; add it in the chart of accounts'; end if;
    insert into fin.account (org_id, code, name, root_type, account_type, is_group, parent_id, bank_name, bank_kind, bank_last4, ifsc)
    values (p_org, v_code, v_name, 'asset', 'bank', false, v_parent, v_bank, p_kind, p_last4, v_ifsc) returning id into v_id;
  else
    update fin.account set name = v_name, bank_name = v_bank, bank_kind = p_kind, bank_last4 = p_last4, ifsc = coalesce(v_ifsc, ifsc)
     where org_id = p_org and id = v_id;
  end if;

  insert into fin.bank_account (org_id, account_id, label, bank_name, ifsc, statement_format, pay_format)
  values (p_org, v_id, left(v_name, 80), v_bank, v_ifsc, v_stmt, v_pay)
  on conflict (org_id, account_id) do update set label = excluded.label, bank_name = excluded.bank_name,
    ifsc = coalesce(excluded.ifsc, fin.bank_account.ifsc);

  if p_gateway is not null then
    select * into g from fin.gateway_setting where id = p_gateway and org_id = p_org for update;
    if g.id is null then raise exception 'Unknown gateway'; end if;
    v_appr := fin.approval_request(p_org, 'master_edit', 'gateway:' || g.id, null, 'Change the bank account a payment gateway settles into',
              jsonb_build_object('hash', encode(extensions.digest(convert_to(concat_ws('|', g.id, v_id), 'utf8'), 'sha256'), 'hex')));
    if v_appr is null then
      update fin.gateway_setting set receipt_account = v_id, updated_by = auth.uid(), updated_at = now() where id = g.id;
    end if;
  end if;
  return jsonb_build_object('account_id', v_id, 'name', v_name, 'pending', v_appr);
end $$;
revoke all on function fin.bank_ledger_save(uuid, text, text, text, text, bigint, bigint, text) from public, anon;
grant execute on function fin.bank_ledger_save(uuid, text, text, text, text, bigint, bigint, text) to authenticated, service_role;
notify pgrst, 'reload schema';
