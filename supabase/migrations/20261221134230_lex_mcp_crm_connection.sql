begin;

alter table lex_mcp.oauth_leases drop constraint oauth_leases_crm_action_scopes;
alter table lex_mcp.oauth_leases add constraint oauth_leases_crm_action_scopes check (
  array_ndims(scopes) = 1 and array_lower(scopes, 1) = 1
  and cardinality(scopes) between 1 and 8 and array_position(scopes, null) is null
  and scopes <@ array['cases:read','leads:read','contacts:read','documents:read',
                      'cases:write','leads:write','contacts:write','documents:write']::text[]
  and (not (scopes && array['cases:write','documents:write']) or scopes @> array['cases:read'])
  and (not (scopes @> array['leads:write']) or scopes @> array['leads:read'])
  and (not (scopes @> array['contacts:write']) or scopes @> array['contacts:read'])
  and (crm_actions_consented_at is not null or scopes = array['cases:read']::text[])
);

-- A CRM grant uses the same issuer, actor and membership checks as the pilot, but
-- has separate credentials and requires a fresh, explicit consent.
create function public.crm_mcp_oauth_create_crm_lease(p_firm_id uuid, p_issuer text, p_days integer, p_include_files boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pilot jsonb;
  v_secret text;
begin
  v_pilot := public.crm_mcp_oauth_create_lease(p_firm_id, p_issuer, p_days);
  if v_pilot is null then return null; end if;
  v_secret := 'lex_crm_oauth_lease_' || encode(extensions.gen_random_bytes(32), 'hex');
  update lex_mcp.oauth_leases
    set lease_hash = extensions.digest(v_secret, 'sha256'),
        scopes = array['leads:read','contacts:read','cases:read','documents:read',
                       'leads:write','contacts:write','cases:write'] ||
          case when p_include_files then array['documents:write'] else array[]::text[] end,
        crm_actions_consented_at = now()
    where lease_hash = extensions.digest(v_pilot->>'lease', 'sha256');
  if not found then raise exception 'Could not create CRM consent'; end if;
  return jsonb_build_object('lease', v_secret, 'expiresAt', v_pilot->'expiresAt');
end;
$$;
create function public.crm_mcp_oauth_exchange_crm(
  p_lease text, p_issuer text, p_user_id uuid, p_firm_id uuid, p_refresh_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lease lex_mcp.oauth_leases;
  v_secret text;
  v_expiry timestamptz;
begin
  if p_lease is null or p_lease !~ '^lex_crm_oauth_lease_[0-9a-f]{64}$'
    or p_issuer is null or p_issuer !~ '^[0-9a-f]{64}$'
    or (p_refresh_hash is not null and p_refresh_hash !~ '^[0-9a-f]{64}$') then return null; end if;
  select l.* into v_lease
    from lex_mcp.oauth_leases l
    join lex_mcp.oauth_issuers i on i.firm_id = l.firm_id and i.issuer_hash = extensions.digest(p_issuer, 'sha256')
    join public.crm_firm_members m on m.firm_id = l.firm_id and m.user_id = l.user_id and m.status = 'active' and m.role = l.role
    join auth.users u on u.id = l.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    where l.lease_hash = extensions.digest(p_lease, 'sha256')
      and l.user_id = p_user_id and l.firm_id = p_firm_id
      and l.crm_actions_consented_at is not null and l.revoked_at is null and l.expires_at > now() + interval '60 seconds'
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
  v_secret := 'lex_crm_oauth_access_' || encode(extensions.gen_random_bytes(32), 'hex');
  v_expiry := least(now() + interval '15 minutes', v_lease.expires_at);
  insert into lex_mcp.oauth_access(token_hash, lease_id, expires_at)
    values (extensions.digest(v_secret, 'sha256'), v_lease.id, v_expiry);
  return jsonb_build_object('access', v_secret, 'expiresAt', v_expiry);
end;
$$;

create function public.crm_mcp_oauth_crm_identity(p_access text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lease lex_mcp.oauth_leases;
begin
  begin
    v_lease := lex_mcp.oauth_resolve_access(p_access, array['cases:read']);
  exception
    when sqlstate 'LM401' then return jsonb_build_object('ok', false, 'error', 'unauthorized');
    when sqlstate 'LM403' then return jsonb_build_object('ok', false, 'error', 'forbidden');
    when sqlstate 'LM429' then return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end;
  return jsonb_build_object('ok', true, 'data', jsonb_build_object(
    'firmId', v_lease.firm_id, 'userId', v_lease.user_id, 'scopes', v_lease.scopes
  ));
end;
$$;

revoke all on function public.crm_mcp_oauth_create_crm_lease(uuid,text,integer,boolean),
  public.crm_mcp_oauth_exchange_crm(text,text,uuid,uuid,text),
  public.crm_mcp_oauth_crm_identity(text) from public, anon, authenticated, service_role;
grant execute on function public.crm_mcp_oauth_create_crm_lease(uuid,text,integer,boolean) to authenticated;
grant execute on function public.crm_mcp_oauth_exchange_crm(text,text,uuid,uuid,text),
  public.crm_mcp_oauth_crm_identity(text), public.crm_mcp_oauth_crm_read(text,text,jsonb),
  public.crm_mcp_oauth_count_leads(text), public.crm_mcp_oauth_prepare_edit(text,text,uuid,integer,jsonb) to anon;

commit;
