-- Private ChatGPT pilot only. Empty issuer table intentionally disables issuance.
-- Existing personal MCP credentials and RPCs are untouched.
begin;

create table lex_mcp.oauth_issuers (
  firm_id uuid primary key references public.crm_firms(id) on delete cascade,
  issuer_hash bytea not null check (octet_length(issuer_hash) = 32)
);
create table lex_mcp.oauth_leases (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references lex_mcp.oauth_issuers(firm_id) on delete cascade,
  user_id uuid not null,
  role public.crm_member_role not null,
  lease_hash bytea not null unique check (octet_length(lease_hash) = 32),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (expires_at > created_at and expires_at <= created_at + interval '720 hours'),
  redeemed_at timestamptz,
  revoked_at timestamptz,
  foreign key (firm_id, user_id) references public.crm_firm_members(firm_id, user_id) on delete cascade
);
create index oauth_leases_user_idx on lex_mcp.oauth_leases(firm_id, user_id);
create table lex_mcp.oauth_refresh_redemptions (
  lease_id uuid not null references lex_mcp.oauth_leases(id) on delete cascade,
  refresh_hash bytea not null check (octet_length(refresh_hash) = 32),
  primary key (lease_id, refresh_hash)
);
create table lex_mcp.oauth_access (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  lease_id uuid not null references lex_mcp.oauth_leases(id) on delete cascade,
  expires_at timestamptz not null,
  window_start timestamptz not null default now(),
  window_count integer not null default 0
);
create index oauth_access_lease_expiry_idx on lex_mcp.oauth_access(lease_id, expires_at);
alter table lex_mcp.oauth_issuers enable row level security;
alter table lex_mcp.oauth_leases enable row level security;
alter table lex_mcp.oauth_refresh_redemptions enable row level security;
alter table lex_mcp.oauth_access enable row level security;
revoke all on lex_mcp.oauth_issuers, lex_mcp.oauth_leases, lex_mcp.oauth_refresh_redemptions, lex_mcp.oauth_access
  from public, anon, authenticated;

-- Mint only for the current authenticated account and an explicitly configured issuer/firm.
create function public.crm_mcp_oauth_create_lease(p_firm_id uuid, p_issuer text, p_days integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_role public.crm_member_role;
  v_secret text;
  v_expiry timestamptz;
begin
  if v_user_id is null or p_days is null or p_days not between 1 and 30
    or p_issuer is null or p_issuer !~ '^[0-9a-f]{64}$' then return null; end if;
  v_expiry := now() + make_interval(hours => p_days * 24);
  select m.role into v_role
    from public.crm_firm_members m
    join auth.users u on u.id = m.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    join lex_mcp.oauth_issuers i on i.firm_id = m.firm_id and i.issuer_hash = extensions.digest(p_issuer, 'sha256')
    where m.firm_id = p_firm_id and m.user_id = v_user_id and m.status = 'active'
    for update of m;
  if not found then return null; end if;
  delete from lex_mcp.oauth_leases where firm_id = p_firm_id and user_id = v_user_id and expires_at <= now();
  update lex_mcp.oauth_leases set revoked_at = now()
    where firm_id = p_firm_id and user_id = v_user_id and revoked_at is null;
  v_secret := 'lex_oauth_lease_' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into lex_mcp.oauth_leases(firm_id, user_id, role, lease_hash, expires_at)
    values (p_firm_id, v_user_id, v_role, extensions.digest(v_secret, 'sha256'), v_expiry);
  return jsonb_build_object('lease', v_secret, 'expiresAt', v_expiry);
end;
$$;

-- Code redemption and refresh consumption are globally single-use, even if OAuth KV is stale
-- or accepts its prior token for lost responses. A reused proof revokes the whole consent.
create function public.crm_mcp_oauth_exchange(
  p_lease text, p_issuer text, p_user_id uuid, p_firm_id uuid, p_refresh_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lease lex_mcp.oauth_leases;
  v_secret text;
  v_expiry timestamptz;
begin
  if p_lease is null or p_lease !~ '^lex_oauth_lease_[0-9a-f]{64}$'
    or p_issuer is null or p_issuer !~ '^[0-9a-f]{64}$'
    or (p_refresh_hash is not null and p_refresh_hash !~ '^[0-9a-f]{64}$') then return null; end if;
  select l.* into v_lease
    from lex_mcp.oauth_leases l
    join lex_mcp.oauth_issuers i on i.firm_id = l.firm_id and i.issuer_hash = extensions.digest(p_issuer, 'sha256')
    join public.crm_firm_members m on m.firm_id = l.firm_id and m.user_id = l.user_id and m.status = 'active' and m.role = l.role
    join auth.users u on u.id = l.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    where l.lease_hash = extensions.digest(p_lease, 'sha256')
      and l.user_id = p_user_id and l.firm_id = p_firm_id
      and l.revoked_at is null and l.expires_at > now() + interval '60 seconds'
    for update of l;
  if not found then return null; end if;
  if p_refresh_hash is null then
    if v_lease.redeemed_at is not null then return null; end if;
    update lex_mcp.oauth_leases set redeemed_at = now() where id = v_lease.id;
  else
    if v_lease.redeemed_at is null then return null; end if;
    insert into lex_mcp.oauth_refresh_redemptions(lease_id, refresh_hash)
      values (v_lease.id, decode(p_refresh_hash, 'hex')) on conflict do nothing;
    if not found then
      update lex_mcp.oauth_leases set revoked_at = now() where id = v_lease.id;
      return null;
    end if;
  end if;
  delete from lex_mcp.oauth_access where lease_id = v_lease.id and expires_at <= now();
  v_secret := 'lex_oauth_access_' || encode(extensions.gen_random_bytes(32), 'hex');
  v_expiry := least(now() + interval '15 minutes', v_lease.expires_at);
  insert into lex_mcp.oauth_access(token_hash, lease_id, expires_at)
    values (extensions.digest(v_secret, 'sha256'), v_lease.id, v_expiry);
  return jsonb_build_object('access', v_secret, 'expiresAt', v_expiry);
end;
$$;

-- Disconnect from LEX. Members can revoke their own; admins/owners of this firm can revoke a
-- specified account. Revocation is independent of KV and affects already issued access tokens.
create function public.crm_mcp_oauth_revoke(p_firm_id uuid, p_user_id uuid default auth.uid())
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.crm_firm_members m
    join auth.users u on u.id = m.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    where m.firm_id = p_firm_id and m.user_id = auth.uid() and m.status = 'active'
      and (m.user_id = p_user_id or m.role in ('owner', 'admin'))
  ) then return false; end if;
  update lex_mcp.oauth_leases set revoked_at = now()
    where firm_id = p_firm_id and user_id = p_user_id and revoked_at is null;
  return true;
end;
$$;

create function lex_mcp.oauth_revoke_on_membership_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update lex_mcp.oauth_leases set revoked_at = now()
    where firm_id = old.firm_id and user_id = old.user_id and revoked_at is null;
  return new;
end;
$$;
create trigger lex_mcp_oauth_membership_changed after update of role, status on public.crm_firm_members
  for each row when (old.role is distinct from new.role or old.status is distinct from new.status)
  execute function lex_mcp.oauth_revoke_on_membership_change();

-- This endpoint can return only the approved case fields even if called outside the Worker.
-- Identity is taken from the verified credential, never from a caller argument.
create function public.crm_mcp_oauth_read(p_access text, p_operation text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_access lex_mcp.oauth_access;
  v_lease lex_mcp.oauth_leases;
  v_result jsonb;
  v_id uuid;
  v_query text;
  v_limit integer;
  v_offset integer;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
begin
  if p_access is null or p_access !~ '^lex_oauth_access_[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  select a.* into v_access from lex_mcp.oauth_access a
    where a.token_hash = extensions.digest(p_access, 'sha256') and a.expires_at > now() for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'unauthorized'); end if;
  select l.* into v_lease from lex_mcp.oauth_leases l
    join public.crm_firm_members m on m.firm_id = l.firm_id and m.user_id = l.user_id and m.status = 'active' and m.role = l.role
    join auth.users u on u.id = l.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    where l.id = v_access.lease_id and l.revoked_at is null and l.expires_at > now();
  if not found then return jsonb_build_object('ok', false, 'error', 'unauthorized'); end if;
  if v_access.window_start <= now() - interval '1 minute' then
    v_access.window_count := 0;
    v_access.window_start := now();
  end if;
  if v_access.window_count >= 120 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;
  update lex_mcp.oauth_access set window_count = v_access.window_count + 1, window_start = v_access.window_start
    where token_hash = v_access.token_hash;
  if p_operation = 'lex_whoami' then
    return jsonb_build_object('ok', true, 'data', jsonb_build_object(
      'userId', v_lease.user_id, 'firmId', v_lease.firm_id, 'scopes', jsonb_build_array('cases:read')));
  end if;
  if p_operation is null or p_operation not in ('lex_search_cases', 'lex_get_case') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  begin
    if jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text) > 1024 then
      raise exception 'Invalid arguments';
    end if;
    if p_operation = 'lex_get_case' then
      if jsonb_typeof(p_args->'id') is distinct from 'string' or (p_args - 'id') <> '{}'::jsonb then
        raise exception 'Invalid case selector';
      end if;
      v_id := (p_args->>'id')::uuid;
      v_limit := 1;
      v_offset := 0;
      v_query := '';
    else
      if (p_args - array['query','limit','offset']) <> '{}'::jsonb
        or jsonb_typeof(p_args->'query') is distinct from 'string'
        or ((p_args->>'query') <> '' and (p_args->>'query') !~ '^AP_[0-9]{1,10}$')
        or (p_args ? 'limit' and (jsonb_typeof(p_args->'limit') <> 'number' or (p_args->>'limit') !~ '^[0-9]+$'))
        or (p_args ? 'offset' and (jsonb_typeof(p_args->'offset') <> 'number' or (p_args->>'offset') !~ '^[0-9]+$'))
      then raise exception 'Invalid search'; end if;
      v_query := p_args->>'query';
      v_limit := coalesce((p_args->>'limit')::integer, 20);
      v_offset := coalesce((p_args->>'offset')::integer, 0);
      if v_limit not between 1 and 50 or v_offset not between 0 and 10000 then raise exception 'Invalid pagination'; end if;
    end if;
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_arguments');
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_lease.user_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_lease.user_id::text, true);
  select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc, r.id), '[]'::jsonb)
    into v_result from (
      select c.id, c.reference,
        case lower(trim(c.general_status))
          when 'active' then 'active' when 'activo' then 'active'
          when 'closed' then 'closed' when 'cerrado' then 'closed'
          when 'archived' then 'archived' when 'archivado' then 'archived'
          else 'unknown'
        end as general_status, c.updated_at
      from public.crm_cases c
      where c.firm_id = v_lease.firm_id and c.reference ~ '^AP_[0-9]{1,10}$'
        and (v_id is null or c.id = v_id) and (v_query = '' or c.reference = v_query)
        and public.crm_can_access_case(c.id)
      order by c.updated_at desc, c.id limit v_limit + 1 offset v_offset
    ) r;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  if p_operation = 'lex_get_case' then
    v_result := jsonb_build_object('record', v_result->0);
  else
    v_result := jsonb_build_object('items', v_result - v_limit,
      'nextOffset', case when jsonb_array_length(v_result) > v_limit then v_offset + v_limit else null end);
  end if;
  return jsonb_build_object('ok', true, 'data', v_result);
end;
$$;

revoke all on function lex_mcp.oauth_revoke_on_membership_change() from public, anon, authenticated;
revoke all on function public.crm_mcp_oauth_create_lease(uuid,text,integer), public.crm_mcp_oauth_revoke(uuid,uuid) from public, anon, authenticated;
revoke all on function public.crm_mcp_oauth_exchange(text,text,uuid,uuid,text), public.crm_mcp_oauth_read(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.crm_mcp_oauth_create_lease(uuid,text,integer), public.crm_mcp_oauth_revoke(uuid,uuid) to authenticated;
grant execute on function public.crm_mcp_oauth_exchange(text,text,uuid,uuid,text), public.crm_mcp_oauth_read(text,text,jsonb) to anon;

commit;
