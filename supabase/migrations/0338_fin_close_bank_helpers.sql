-- 0338: banking permission helpers were executable by anon (PUBLIC default). Signed-in callers keep execute (row policies use them).
revoke execute on function fin._bank_manage(uuid), fin._bank_view(uuid), fin._bank_secret_admin(uuid) from public, anon;
grant execute on function fin._bank_manage(uuid), fin._bank_view(uuid), fin._bank_secret_admin(uuid) to authenticated, service_role;
