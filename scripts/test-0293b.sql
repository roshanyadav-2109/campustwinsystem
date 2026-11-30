do $$ begin
  if has_function_privilege('authenticated', 'hr._tax_deductions(uuid,bigint,date,text,numeric,numeric,numeric,numeric,numeric)', 'execute')
     or has_function_privilege('anon', 'hr._tax_deductions(uuid,bigint,date,text,numeric,numeric,numeric,numeric,numeric)', 'execute') then
    raise exception 'FAIL: _tax_deductions still callable';
  end if;
end $$;
