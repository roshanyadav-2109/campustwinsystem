-- 0356b: package E follow-ups, found in review after 0356 went live. Idempotent. Needs 0356 and 0348.
--   * the open API shows a confidential case as id, reference, type and the confidential flag only (no status, no dates), like its webhooks;
--     a status or updated_since filter leaves confidential cases out (it would show when one moved)
--   * no ticket.breached webhook for imported tickets (their clocks start at the historic date, so they breach at once)
--   * desk.import_commit stops after about 4 seconds and says how many are left (8 s statement limit); the caller asks again
--   * data export leaves out every row that points at a confidential ticket through ANY foreign key to desk.ticket or a ticket_id column
--   * desk.demo_extend_e: made-up help articles for the demo organisation
begin;

create or replace function desk.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k desk.api_key; u desk.api_key_use; v_res jsonb; v_lim integer; v_cur bigint := 0; v_ctxt text; v_since timestamptz; v_id bigint; v_slug text;
  v_act text; v_entity text; v_write boolean := p_method = 'POST'; v_scope text; v_rows jsonb; v_rh text; v_kind text := 'view';
  v_status integer := 200; v_prev text; v_cnt integer; v_limit integer; v_d jsonb; v_q0 text; v_req boolean; v_tq tsquery; v_n integer;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], '');
  ty desk.ticket_type; v_type bigint; v_kindt text; v_prio text; v_ext text; v_prod text; v_in jsonb; v_c jsonb; v_name text; v_ans jsonb;
begin
  if p_token is null or p_token !~ '^edk_[0-9a-f]{48}$' then return desk._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from desk.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return desk._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not desk.subscribed(k.org_id) then return desk._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity Desk plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return desk._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  v_limit := k.rate_limit; v_q0 := current_setting('desk.quiet', true);
  perform set_config('desk.quiet', 'on', true);
  insert into desk.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = desk.api_key_use.total + 1,
    win_count = case when desk.api_key_use.win_start is null or desk.api_key_use.win_start < now() - interval '1 minute' then 1 else desk.api_key_use.win_count + 1 end,
    win_start = case when desk.api_key_use.win_start is null or desk.api_key_use.win_start < now() - interval '1 minute' then now() else desk.api_key_use.win_start end
  returning * into u;
  perform set_config('desk.quiet', coalesce(v_q0, ''), true);
  if u.win_count > v_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', v_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || v_limit || ' a minute for this key')));
  end if;
  v_req := 'requesters:read' = any (k.scopes);

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    v_ctxt := nullif(p_q ->> 'cursor', '');
    if v_ctxt is not null and v_ctxt !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
    if v_ctxt is not null then v_cur := v_ctxt::bigint; end if;
    v_since := nullif(p_q ->> 'updated_since', '')::timestamptz;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
    v_slug := case when v_p2 <> '' and v_id is null and lower(v_p2) ~ '^[a-z0-9][a-z0-9-]{0,78}$' then lower(v_p2) end;
  exception when others then return desk._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor or updated_since)'); end;

  -- ---- route to scope
  v_entity := 'api:' || v_p1;
  v_scope := case
    when cardinality(p_path) > 2 or cardinality(p_path) = 0 then null
    when v_p1 = 'whoami' and p_method = 'GET' and cardinality(p_path) = 1 then ''
    when v_p1 = 'ticket-types' and p_method = 'GET' and cardinality(p_path) = 1 then 'tickets:read'
    when v_p1 = 'tickets' and p_method = 'GET' then 'tickets:read'
    when v_p1 = 'tickets' and p_method = 'POST' and cardinality(p_path) = 1 then 'tickets:write'
    when v_p1 = 'articles' and p_method = 'GET' then 'articles:read'
    else null end;
  if v_scope is null then return desk._api_err(404, 'not_found', 'No such endpoint'); end if;

  v_act := case when v_write then 'api_write' else 'api_read' end;
  if v_write then v_kind := 'change'; end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    insert into desk.audit_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua)
    values (k.org_id, 'API key: ' || k.name, 'refused', 'api_refused', v_entity, null, left(k.name || ' needs ' || v_scope, 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    return desk._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access');
  end if;
  if v_write and not desk.writable(k.org_id) then
    return desk._api_err(402, 'read_only', 'This organisation''s trial or plan has ended, so Eternity Desk is read-only');
  end if;

  -- ---- idempotency for writes
  if v_write and p_idem is not null then
    if char_length(p_idem) > 80 then return desk._api_err(400, 'bad_idempotency_key', 'Idempotency-Key is at most 80 characters'); end if;
    v_rh := encode(sha256(convert_to(p_method || ' ' || array_to_string(p_path, '/') || ' ' || coalesce(p_body::text, ''), 'utf8')), 'hex');
    select jsonb_build_object('status', i.status, 'body', i.body, 'replay', true), i.req_hash into v_res, v_prev from desk.api_idem i where i.key_id = k.id and i.idem = p_idem;
    if v_res is not null then
      if v_prev is distinct from v_rh then return desk._api_err(422, 'idempotency_conflict', 'This Idempotency-Key was already used with a different request'); end if;
      return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
    end if;
  end if;

  begin
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'organisation', (select o.name from core.organisation o where o.id = k.org_id)));

    elsif v_p1 = 'ticket-types' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select t.id, t.name, t.kind, t.description, t.audience from desk.ticket_type t
         where t.org_id = k.org_id and t.id > v_cur and t.active and t.public and not t.confidential order by t.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', desk._api_page(v_rows, v_lim));

    elsif v_p1 = 'tickets' and p_method = 'GET' then
      if v_id is null and v_p2 <> '' then v_res := desk._api_err(404, 'not_found', 'Ticket not found');
      elsif v_id is not null then
        select to_jsonb(r) into v_d from (
          select t.id, t.ref, case when t.confidential then null else t.subject end as subject, case when t.confidential then null else t.description end as description,
                 case when t.confidential then null else t.kind end as kind, t.type_id, tp.name as type, case when t.confidential then null else t.priority end as priority, case when t.confidential then null else t.status end as status,
                 case when t.confidential then null else t.source end as source, case when t.confidential then null else t.source_product end as source_product,
                 case when t.confidential then null else t.source_ref end as source_ref, case when t.confidential then null else t.answers end as answers,
                 case when t.confidential then null else t.created_at end as created_at, case when t.confidential then null else t.updated_at end as updated_at,
                 case when t.confidential then null else t.first_response_at end as first_response_at, case when t.confidential then null else t.resolved_at end as resolved_at,
                 case when t.confidential then null else t.closed_at end as closed_at, t.confidential,
                 case when v_req and not t.confidential and not t.anonymous then jsonb_build_object('name', t.requester_name, 'email', t.requester_email, 'kind', t.requester_kind) end as requester,
                 case when t.confidential then null else (select jsonb_agg(jsonb_build_object('id', m.id, 'author_kind', m.author_kind, 'formal', m.formal, 'body', m.body, 'created_at', m.created_at) order by m.id)
                    from (select * from desk.message x where x.ticket_id = t.id and not x.internal order by x.id limit 200) m) end as messages
            from desk.ticket t left join desk.ticket_type tp on tp.org_id = t.org_id and tp.id = t.type_id
           where t.org_id = k.org_id and t.id = v_id) r;
        v_res := case when v_d is null then desk._api_err(404, 'not_found', 'Ticket not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        if coalesce(p_q ->> 'status', 'x') not in ('x', 'open', 'in_progress', 'waiting', 'on_hold', 'resolved', 'closed') then raise exception 'status'; end if;
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select t.id, t.ref, case when t.confidential then null else t.subject end as subject, case when t.confidential then null else t.kind end as kind, t.type_id, tp.name as type,
                 case when t.confidential then null else t.priority end as priority, case when t.confidential then null else t.status end as status, case when t.confidential then null else t.source end as source,
                 case when t.confidential then null else t.source_product end as source_product, case when t.confidential then null else t.source_ref end as source_ref,
                 case when t.confidential then null else t.created_at end as created_at, case when t.confidential then null else t.updated_at end as updated_at,
                 case when t.confidential then null else t.resolved_at end as resolved_at, t.confidential,
                 case when v_req and not t.confidential and not t.anonymous then jsonb_build_object('name', t.requester_name, 'email', t.requester_email, 'kind', t.requester_kind) end as requester
            from desk.ticket t left join desk.ticket_type tp on tp.org_id = t.org_id and tp.id = t.type_id
           where t.org_id = k.org_id and t.id > v_cur
             and (p_q ->> 'status' is null or t.status = p_q ->> 'status')
             and (p_q ->> 'type_id' is null or t.type_id = (p_q ->> 'type_id')::bigint)
             and (v_since is null or t.updated_at >= v_since)
             and (not t.confidential or (p_q ->> 'status' is null and v_since is null))   -- a filter on status or time would show when a confidential case moved
             and (p_q ->> 'source_product' is null or (not t.confidential and t.source_product = p_q ->> 'source_product'))
             and (p_q ->> 'source_ref' is null or (not t.confidential and t.source_ref = p_q ->> 'source_ref'))
           order by t.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', desk._api_page(v_rows, v_lim));
      end if;

    elsif v_p1 = 'articles' then
      if coalesce(p_q ->> 'audience', 'public') not in ('public', 'requesters') then raise exception 'status'; end if;
      if v_p2 <> '' then
        select to_jsonb(r) into v_d from (
          select a.id, a.slug, a.title, a.body, a.audience, c.name as category, a.updated_at from desk.article a left join desk.category c on c.org_id = a.org_id and c.id = a.category_id
           where a.org_id = k.org_id and a.published and a.audience in ('public', 'requesters') and ((v_id is not null and a.id = v_id) or (v_id is null and a.slug = v_slug))) r;
        v_res := case when v_d is null then desk._api_err(404, 'not_found', 'Article not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        if nullif(btrim(p_q ->> 'q'), '') is not null then v_tq := websearch_to_tsquery('english', left(p_q ->> 'q', 100)); end if;
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select a.id, a.slug, a.title, a.audience, c.name as category, left(regexp_replace(a.body, '\s+', ' ', 'g'), 200) as excerpt, a.updated_at
            from desk.article a left join desk.category c on c.org_id = a.org_id and c.id = a.category_id
           where a.org_id = k.org_id and a.id > v_cur and a.published and a.audience in ('public', 'requesters')
             and (p_q ->> 'audience' is null or a.audience = p_q ->> 'audience') and (v_tq is null or a.search @@ v_tq)
           order by a.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', desk._api_page(v_rows, v_lim));
      end if;

    -- ================================================================== write: create a ticket
    elsif v_p1 = 'tickets' and p_method = 'POST' then
      if p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := desk._api_err(400, 'bad_body', 'Send a JSON object');
      else
        v_type := nullif(p_body ->> 'type_id', '')::bigint;
        if v_type is not null then
          select * into ty from desk.ticket_type t where t.org_id = k.org_id and t.id = v_type;
          if ty.id is null or not ty.active or not ty.public or ty.confidential then
            v_res := desk._api_err(422, 'bad_type', 'type_id must be one of your public request types (GET /ticket-types). Confidential and statutory types are raised in the app.');
          end if;
        end if;
        v_kindt := coalesce(nullif(p_body ->> 'kind', ''), 'request'); v_prio := coalesce(nullif(p_body ->> 'priority', ''), 'normal');
        v_ext := nullif(btrim(p_body ->> 'external_ref'), ''); v_prod := coalesce(nullif(btrim(p_body ->> 'source_product'), ''), 'api');
        v_c := coalesce(p_body -> 'requester', '{}'::jsonb);
        v_name := coalesce(nullif(btrim(p_body ->> 'requester_name'), ''), nullif(btrim(v_c ->> 'name'), ''));
        v_ans := coalesce(p_body -> 'answers', '{}'::jsonb);
        if v_res is not null then null;
        elsif char_length(btrim(coalesce(p_body ->> 'subject', ''))) not between 1 and 200 then v_res := desk._api_err(422, 'bad_subject', 'subject is required (up to 200 characters)');
        elsif char_length(btrim(coalesce(p_body ->> 'description', ''))) not between 1 and 8000 then v_res := desk._api_err(422, 'bad_description', 'description is required (up to 8000 characters)');
        elsif v_kindt not in ('request', 'complaint', 'grievance', 'incident') then v_res := desk._api_err(422, 'bad_kind', 'kind is request, complaint, grievance or incident');
        elsif v_prio not in ('low', 'normal', 'high', 'urgent') then v_res := desk._api_err(422, 'bad_priority', 'priority is low, normal, high or urgent');
        elsif v_name is null or char_length(v_name) > 150 then v_res := desk._api_err(422, 'bad_requester', 'requester_name is required (up to 150 characters)');
        elsif jsonb_typeof(v_ans) <> 'object' then v_res := desk._api_err(422, 'bad_answers', 'answers is an object of form field keys and values');
        elsif v_ext is not null and char_length(v_ext) > 120 then v_res := desk._api_err(422, 'too_long', 'external_ref is at most 120 characters');
        elsif v_prod !~ '^[a-z0-9_-]{1,40}$' then v_res := desk._api_err(422, 'bad_source_product', 'source_product is small letters, numbers, dashes and underscores (up to 40)');
        else
          -- who it is from: only what the caller asserts; "verified" is never accepted from an API key
          v_in := jsonb_build_object('source', 'api', 'subject', btrim(p_body ->> 'subject'), 'description', btrim(p_body ->> 'description'), 'kind', v_kindt, 'priority', v_prio,
            'answers', v_ans, 'anonymous', false,
            'requester', jsonb_strip_nulls(jsonb_build_object('name', v_name, 'email', coalesce(p_body ->> 'requester_email', v_c ->> 'email'), 'phone', coalesce(p_body ->> 'requester_phone', v_c ->> 'phone'),
              'person_ref', coalesce(p_body ->> 'person_ref', v_c ->> 'person_ref'),
              'kind', case when coalesce(p_body ->> 'requester_kind', v_c ->> 'kind') in ('student', 'parent', 'staff', 'other') then coalesce(p_body ->> 'requester_kind', v_c ->> 'kind') end)));
          if v_type is not null then v_in := v_in || jsonb_build_object('type_id', v_type); end if;
          if v_ext is not null then v_in := v_in || jsonb_build_object('source_product', v_prod, 'source_ref', v_ext); end if;
          v_d := desk.create_ticket(k.org_id, v_in);
          if (v_d ->> 'created')::boolean then
            v_id := (v_d ->> 'id')::bigint;
            v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id, 'ref', v_d ->> 'ref', 'public_token', v_d ->> 'token', 'created', true)));
          else
            v_res := jsonb_build_object('status', 409, 'body', jsonb_build_object('error', jsonb_build_object('code', 'duplicate_external_ref', 'message', 'A ticket with this external_ref already exists'),
              'data', jsonb_build_object('id', (v_d ->> 'id')::bigint, 'ref', v_d ->> 'ref')));
          end if;
        end if;
      end if;
    end if;
    if v_res is null then v_res := desk._api_err(404, 'not_found', 'No such endpoint'); end if;
    v_cnt := case when v_res -> 'body' ? 'data' and jsonb_typeof(v_res -> 'body' -> 'data') = 'array' then jsonb_array_length(v_res -> 'body' -> 'data') end;
  exception when others then
    v_res := case when sqlerrm = 'cursor' or sqlerrm = 'status' then desk._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, status, audience)')
                  when sqlstate in ('22P02', '22007', '22008', '22003', '23502', '23514', '23505', '23503', 'P0001') then desk._api_err(422, 'refused', left(sqlerrm, 300))
                  else desk._api_err(500, 'server_error', 'The request could not be completed') end;
  end;

  -- ---- log (one line per call) and keep the answer for the Idempotency-Key
  v_status := (v_res ->> 'status')::int;
  perform set_config('desk.quiet', 'on', true);
  insert into desk.audit_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua, detail)
  values (k.org_id, 'API key: ' || k.name, case when v_status >= 400 then 'refused' else v_kind end, case when v_status >= 400 then 'api_failed' else v_act end, v_entity,
          coalesce(v_id::text, v_res -> 'body' -> 'data' ->> 'id'),
          left(k.name || ' ' || p_method || ' /' || array_to_string(p_path, '/'), 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api',
          case when v_cnt is not null then jsonb_build_object('rows', v_cnt, 'status', v_status) else jsonb_build_object('status', v_status) end);
  if v_write and p_idem is not null and v_status < 500 and v_status <> 429 then
    insert into desk.api_idem (key_id, idem, req_hash, status, body) values (k.id, p_idem, v_rh, v_status, v_res -> 'body') on conflict do nothing;
  end if;
  perform set_config('desk.quiet', coalesce(v_q0, ''), true);
  return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
end $$;

create or replace function desk.wh_trg_ticket_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; t desk.ticket;
begin
  begin
    if not desk._wh_bulk() then
      for r in select n.id, o.status as old_status, n.status as new_status,
                      (n.respond_breached_at is not null and o.respond_breached_at is null) as resp,
                      (n.resolve_breached_at is not null and o.resolve_breached_at is null) as res
                 from new_rows n join old_rows o on o.id = n.id
                where n.status is distinct from o.status
                   or (n.respond_breached_at is not null and o.respond_breached_at is null)
                   or (n.resolve_breached_at is not null and o.resolve_breached_at is null) loop
        select * into t from desk.ticket x where x.id = r.id;
        if r.new_status is distinct from r.old_status and desk._webhook_wanted(t.org_id, 'ticket.status_changed') then
          perform desk.webhook_emit(t.org_id, 'ticket.status_changed',
            jsonb_build_object('ticket', desk._wh_ticket(t)) || case when t.confidential then '{}'::jsonb else jsonb_build_object('from', r.old_status, 'to', r.new_status) end);
        end if;
        if r.resp and t.source is distinct from 'import' and desk._webhook_wanted(t.org_id, 'ticket.breached') then
          perform desk.webhook_emit(t.org_id, 'ticket.breached', jsonb_build_object('ticket', desk._wh_ticket(t), 'which', 'respond', 'breached_at', t.respond_breached_at));
        end if;
        if r.res and t.source is distinct from 'import' and desk._webhook_wanted(t.org_id, 'ticket.breached') then
          perform desk.webhook_emit(t.org_id, 'ticket.breached', jsonb_build_object('ticket', desk._wh_ticket(t), 'which', 'resolve', 'breached_at', t.resolve_breached_at));
        end if;
      end loop;
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;

create or replace function desk.import_commit(p_batch bigint, p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b desk.import_batch; r record; d jsonb; v_res jsonb; v_done integer := 0; v_left integer; v_q text := current_setting('desk.quiet', true); v_bulk text := current_setting('desk.import_bulk', true);
  v_start timestamptz := clock_timestamp(); v_type bigint; v_cat bigint; v_st text; v_email text; v_res_at timestamptz; v_in jsonb; v_tid bigint;
begin
  select * into b from desk.import_batch where id = p_batch;
  if b.id is null then raise exception 'Import not found'; end if;
  perform desk._import_head(b.org_id);
  if b.status not in ('staged', 'running') then raise exception 'This import is already finished or cancelled'; end if;
  perform set_config('desk.import_bulk', 'on', true);
  for r in select * from desk.import_row x where x.batch_id = b.id and x.status = 'ready' order by x.row_no limit least(greatest(coalesce(p_limit, 100), 1), 200) for update skip locked loop
    exit when clock_timestamp() - v_start > interval '4 seconds';   -- the caller asks again for the rest (8 s limit per statement)
    d := r.data;
    begin
      select t.id into v_type from desk.ticket_type t where t.org_id = b.org_id and lower(t.name) = lower(btrim(coalesce(d ->> 'type', ''))) and not t.confidential;
      select c.id into v_cat from desk.category c where c.org_id = b.org_id and lower(c.name) = lower(btrim(coalesce(d ->> 'category', '')));
      v_st := desk._import_status(d ->> 'status');
      v_email := nullif(lower(btrim(d ->> 'requester_email')), '');
      v_res_at := desk._import_ts(d ->> 'resolved_at');
      v_in := jsonb_strip_nulls(jsonb_build_object(
        'subject', btrim(d ->> 'subject'), 'description', coalesce(nullif(btrim(d ->> 'description'), ''), btrim(d ->> 'subject')),
        'kind', lower(nullif(btrim(d ->> 'kind'), '')), 'priority', case lower(nullif(btrim(d ->> 'priority'), '')) when 'medium' then 'normal' else lower(nullif(btrim(d ->> 'priority'), '')) end,
        'type_id', v_type, 'category_id', v_cat, 'created_at', desk._import_ts(d ->> 'created_at'),
        'requester', jsonb_build_object('name', coalesce(nullif(btrim(d ->> 'requester_name'), ''), 'Unknown'), 'email', v_email, 'phone', nullif(btrim(d ->> 'requester_phone'), ''))));
      v_res := desk.import_ticket(b.org_id, b.source_product, r.src_ref, v_in);
      v_tid := (v_res ->> 'ticket_id')::bigint;
      if (v_res ->> 'created')::boolean then
        if v_st <> 'open' then
          update desk.ticket set requester_email = null where id = v_tid and requester_email is not null;
          update desk.ticket set status = v_st, resolved_at = case when v_st in ('resolved', 'closed') then coalesce(v_res_at, created_at) end where id = v_tid;
          if v_st = 'closed' then update desk.ticket set closed_at = coalesce(v_res_at, created_at) where id = v_tid; end if;
          if v_email is not null then update desk.ticket set requester_email = v_email where id = v_tid; end if;
        end if;
        perform set_config('desk.quiet', 'on', true);
        update desk.import_row set status = 'done', ticket_id = v_tid, data = '{}'::jsonb, error = null where id = r.id;
        perform set_config('desk.quiet', coalesce(v_q, ''), true);
        v_done := v_done + 1;
      else
        perform set_config('desk.quiet', 'on', true);
        update desk.import_row set status = 'duplicate', ticket_id = v_tid, data = '{}'::jsonb where id = r.id;
        perform set_config('desk.quiet', coalesce(v_q, ''), true);
      end if;
    exception when others then
      perform set_config('desk.quiet', 'on', true);
      update desk.import_row set status = 'failed', error = left(sqlerrm, 300), data = '{}'::jsonb where id = r.id;
      perform set_config('desk.quiet', coalesce(v_q, ''), true);
    end;
  end loop;
  perform set_config('desk.import_bulk', coalesce(v_bulk, ''), true);
  select count(*) into v_left from desk.import_row x where x.batch_id = b.id and x.status = 'ready';
  perform set_config('desk.quiet', 'on', true);
  update desk.import_batch set status = case when v_left = 0 then 'done' else 'running' end, committed_at = case when v_left = 0 then now() end,
         counts = (select coalesce(jsonb_object_agg(s, n), '{}') from (select x.status s, count(*) n from desk.import_row x where x.batch_id = b.id group by x.status) y)
   where id = b.id;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
  perform desk._log(b.org_id, 'batch', 'imported', 'import_batch', b.id::text, b.source_product || ' import', null, null, null, jsonb_build_object('created', v_done, 'batch', b.id));
  return jsonb_build_object('done', v_done, 'remaining', v_left);
end $$;


-- ------------------------------------------------------------------ data export: leave out every row that points at a confidential ticket
-- The columns that point at a ticket are read from the catalogue (every foreign key to desk.ticket, and any column called ticket_id),
-- so a table added later by another package is covered, and ticket_link (a_id, b_id) too. The ticket's own merged_into is not one.
drop function if exists desk._export_names(uuid);
create or replace function desk._export_names(p_org uuid) returns table (name text, has_id boolean, ticket_cols text[])
language sql stable security definer set search_path = '' as $$
  select c.relname::text,
         exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'id' and not x.attisdropped),
         case when c.relname = 'ticket' then '{}'::text[] else
           coalesce((select array_agg(distinct q.attname::text) from (
              select a.attname from pg_attribute a where a.attrelid = c.oid and a.attname = 'ticket_id' and not a.attisdropped
              union
              select a.attname from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
               where k.conrelid = c.oid and k.contype = 'f' and k.confrelid = 'desk.ticket'::regclass and a.attname <> 'org_id') q), '{}'::text[]) end
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'desk' and c.relkind in ('r', 'p') and not c.relispartition
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
     and c.relname !~* '(secret|credential|session|api_key|api_idem|webhook|import_row|demo|audit_event|access_event|article_vote|anon|ref_log|rate_hit|file_purge|upload_note|signup|billing|invoice|break_glass)'
$$;

create or replace function desk._export_filter(p_table text, p_cols text[]) returns text
language sql immutable set search_path = '' as $$
  select case when p_table = 'ticket' then ' and not t.confidential'
              when cardinality(p_cols) > 0 then ' and not exists (select 1 from desk.ticket k where k.confidential and k.id in (' || (select string_agg('t.' || quote_ident(c), ', ') from unnest(p_cols) c) || '))'
              else '' end
$$;

create or replace function desk.export_begin(p_org uuid) returns table (name text, rows bigint, paged boolean)
language plpgsql security definer set search_path = '' as $$
declare r record; v_n bigint;
begin
  if not (desk.has_role(p_org, 'owner') or desk.has_role(p_org, 'desk_admin')) then raise exception 'Only an owner or desk admin can export all data'; end if;
  perform desk.audit_event(p_org, 'export', 'download', 'all_data', null, 'Full data export');
  perform desk.access_event(p_org, 'export', 'all_data', null, 'Full data export (confidential cases left out)');
  for r in select * from desk._export_names(p_org) order by 1 loop
    execute format('select count(*) from desk.%I t where t.org_id = $1%s', r.name, desk._export_filter(r.name, r.ticket_cols)) into v_n using p_org;
    name := r.name; rows := v_n; paged := r.has_id; return next;
  end loop;
end $$;

create or replace function desk.export_table(p_org uuid, p_table text, p_after bigint default 0, p_limit integer default 2000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_rows jsonb; v_last bigint; v_more boolean := false; v_lim int := greatest(1, least(coalesce(p_limit, 2000), 5000)); v_where text;
begin
  if not (desk.has_role(p_org, 'owner') or desk.has_role(p_org, 'desk_admin')) then raise exception 'Only an owner or desk admin can export all data'; end if;
  select * into r from desk._export_names(p_org) x where x.name = p_table;
  if r.name is null then raise exception 'Unknown table'; end if;
  v_where := desk._export_filter(r.name, r.ticket_cols);
  if r.has_id then
    execute format($q$select coalesce(jsonb_agg(desk._export_clean(to_jsonb(t)) order by t.id), '[]'::jsonb), max(t.id) from (select * from desk.%I t where t.org_id = $1 and t.id > $2 %s order by t.id limit $3) t$q$, r.name, v_where)
      into v_rows, v_last using p_org, coalesce(p_after, 0), v_lim + 1;
    if jsonb_array_length(v_rows) > v_lim then
      v_more := true; v_rows := v_rows - v_lim; v_last := (v_rows -> (v_lim - 1) ->> 'id')::bigint;
    end if;
  else
    execute format($q$select coalesce(jsonb_agg(desk._export_clean(to_jsonb(t))), '[]'::jsonb) from desk.%I t where t.org_id = $1 %s$q$, r.name, v_where) into v_rows using p_org;
  end if;
  return jsonb_build_object('table', p_table, 'rows', v_rows, 'last_id', v_last, 'more', v_more);
end $$;

revoke all on function desk._export_names(uuid), desk._export_filter(text, text[]) from public, anon, authenticated;
revoke all on function desk.export_begin(uuid), desk.export_table(uuid, text, bigint, integer) from public, anon;
grant execute on function desk.export_begin(uuid), desk.export_table(uuid, text, bigint, integer) to authenticated, service_role;

-- ------------------------------------------------------------------ demo content for the knowledge base (called by desk.demo_rebuild)
create or replace function desk.demo_extend_e(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare
  u_owner uuid := (p_users ->> 'owner')::uuid; u_agent uuid := (p_users ->> 'agent')::uuid;
  a1 bigint; a2 bigint; a3 bigint; a4 bigint; a5 bigint; a6 bigint; v_cat bigint; v_q text := current_setting('desk.quiet', true);
begin
  select c.id into v_cat from desk.category c where c.org_id = p_org order by c.id limit 1;
  perform desk._demo_as(u_owner);
  a1 := desk.article_save(p_org, null, 'How do I get my fee receipt?', E'Receipts are issued the same day a payment is posted.\n\n## Steps\n\n- Open the student or parent app and go to Fees\n- Tap Receipts and choose the instalment\n- Download the PDF\n\nIf the receipt is missing after one working day, [raise a request](https://example.com/help) and quote the payment reference.', v_cat, 'public', true);
  a2 := desk.article_save(p_org, null, 'How do I track a request I raised?', E'When you send a request you get a reference and a private tracking link.\n\n- Open the link to see the status, the conversation and the expected date\n- Reply or add a document from the same page\n- Keep the link safe: anyone with it can see the conversation', null, 'public', true);
  a3 := desk.article_save(p_org, null, 'Office hours and holidays', E'The offices are open Monday to Saturday, 9:30 am to 4:30 pm.\n\nResponse times are counted in office hours, so a request sent on Saturday evening is first answered on Monday.', null, 'public', true);
  a4 := desk.article_save(p_org, null, 'Applying for hostel leave', E'Leave of absence from the hostel is requested through the Hostel request type.\n\n- Give the dates and the reason\n- Parents are informed by the warden\n- Leave over seven days needs the warden''s written approval', null, 'public', true);
  a5 := desk.article_save(p_org, null, 'What happens after your request is resolved', E'When a request is marked resolved you can still reply for seven days. A reply reopens it. After that it is closed and a new request is needed.', null, 'requesters', true);
  a6 := desk.article_save(p_org, null, 'Refunds above 5,000: approval steps (staff only)', E'Refunds above 5,000 need the head of accounts.\n\n- Attach the original receipt\n- Add the reason as an internal note\n- Assign to Accounts and fees and set the priority to high', null, 'agents', true);
  perform desk.article_set_related(p_org, a1, array[a2, a5]);
  perform desk.article_set_related(p_org, a2, array[a1, a5]);
  perform desk._demo_as(null);
  insert into desk.kb_editor (org_id, user_id, granted_by) values (p_org, u_agent, u_owner) on conflict do nothing;
  perform set_config('desk.quiet', 'on', true);
  insert into desk.article_stat (article_id, org_id, views, yes, no, deflected) values
    (a1, p_org, 1240, 96, 7, 41), (a2, p_org, 860, 58, 3, 22), (a3, p_org, 410, 21, 2, 0), (a4, p_org, 330, 17, 4, 9), (a5, p_org, 150, 8, 0, 0)
  on conflict (article_id) do update set views = excluded.views, yes = excluded.yes, no = excluded.no, deflected = excluded.deflected;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
end $fn$;
revoke all on function desk.demo_extend_e(uuid, jsonb) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
