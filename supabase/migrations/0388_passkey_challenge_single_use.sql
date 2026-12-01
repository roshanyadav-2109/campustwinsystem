-- 0388 (Fable Low, fingerprint): a passkey challenge is now also kept on the server and can be used once. Until now it lived only in
-- a signed 5-minute cookie, so a captured assertion plus its cookie could be replayed inside the window (a synced passkey's counter
-- stays 0, so the counter check did not help). The hash of the challenge is stored when it is issued and removed when it is used.
create table if not exists core.passkey_challenge (
  hash text primary key,
  expires_at timestamptz not null default now() + interval '5 minutes');
alter table core.passkey_challenge enable row level security;
revoke all on core.passkey_challenge from public, anon, authenticated;
grant select, insert, update, delete on core.passkey_challenge to service_role;

create or replace function core.passkey_challenge_issue(p_challenge text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from core.passkey_challenge where expires_at < now();
  insert into core.passkey_challenge (hash) values (encode(sha256(convert_to(p_challenge, 'utf8')), 'hex')) on conflict do nothing;
end $$;

-- True once, for a challenge that was issued here and has not expired or been used.
create or replace function core.passkey_challenge_use(p_challenge text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from core.passkey_challenge where hash = encode(sha256(convert_to(p_challenge, 'utf8')), 'hex') and expires_at >= now();
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function core.passkey_challenge_issue(text), core.passkey_challenge_use(text) from public, anon, authenticated;
grant execute on function core.passkey_challenge_issue(text), core.passkey_challenge_use(text) to service_role;
