-- Dark foundation for a separately consented CRM connection. No transport role is
-- granted access, no issuer enabled, and the legacy cases-only functions are unchanged.
begin;

alter table lex_mcp.oauth_leases
  add column scopes text[] not null default array['cases:read']::text[],
  add column crm_actions_consented_at timestamptz,
  add constraint oauth_leases_crm_action_scopes check (
    array_ndims(scopes) = 1 and array_lower(scopes, 1) = 1
    and cardinality(scopes) between 1 and 7 and array_position(scopes, null) is null
    and scopes <@ array['cases:read','leads:read','contacts:read','documents:read',
                        'cases:write','leads:write','contacts:write']::text[]
    and (not (scopes @> array['cases:write']) or scopes @> array['cases:read'])
    and (not (scopes @> array['leads:write']) or scopes @> array['leads:read'])
    and (not (scopes @> array['contacts:write']) or scopes @> array['contacts:read'])
    and (crm_actions_consented_at is not null or scopes = array['cases:read']::text[])
  );

-- Private helper for gateway RPCs. The caller cannot supply an actor or a firm.
create function lex_mcp.oauth_resolve_access(p_access text, p_required_scopes text[])
returns lex_mcp.oauth_leases language plpgsql set search_path = '' as $$
declare
  v_access lex_mcp.oauth_access;
  v_lease lex_mcp.oauth_leases;
begin
  if p_access is null or p_access !~ '^lex_crm_oauth_access_[0-9a-f]{64}$' then
    raise exception 'unauthorized' using errcode = 'LM401';
  end if;
  select a.* into v_access from lex_mcp.oauth_access a
    where a.token_hash = extensions.digest(p_access, 'sha256') and a.expires_at > now() for update;
  if not found then raise exception 'unauthorized' using errcode = 'LM401'; end if;
  select l.* into v_lease from lex_mcp.oauth_leases l
    join public.crm_firm_members m on m.firm_id = l.firm_id and m.user_id = l.user_id
      and m.status = 'active' and m.role = l.role
    join auth.users u on u.id = l.user_id and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
    where l.id = v_access.lease_id and l.revoked_at is null and l.expires_at > now();
  if not found then raise exception 'unauthorized' using errcode = 'LM401'; end if;
  if v_lease.crm_actions_consented_at is null
    or coalesce(cardinality(p_required_scopes), 0) = 0
    or (v_lease.scopes @> p_required_scopes) is not true then
    raise exception 'forbidden' using errcode = 'LM403';
  end if;
  if v_access.window_start <= now() - interval '1 minute' then
    v_access.window_count := 0;
    v_access.window_start := now();
  end if;
  if v_access.window_count >= 120 then raise exception 'rate_limited' using errcode = 'LM429'; end if;
  update lex_mcp.oauth_access set window_count = v_access.window_count + 1, window_start = v_access.window_start
    where token_hash = v_access.token_hash;
  return v_lease;
end;
$$;

-- SQL enforces the same ACLs even if the future HTTP transport gets a tool wrong.
-- The caller’s claim settings are restored after each authorized read.
create function public.crm_mcp_oauth_crm_read(p_access text, p_operation text, p_args jsonb)
returns jsonb language plpgsql security definer
set search_path = ''
as $$
declare
  v_lease lex_mcp.oauth_leases;
  v_subject text;
  v_detail boolean := false;
  v_documents boolean := false;
  v_required text[];
  v_result jsonb;
  v_id uuid;
  v_query text := '';
  v_limit int := 20;
  v_offset int := 0;
  v_previous_claims text := current_setting('request.jwt.claims', true);
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
  case p_operation
    when 'lex_search_leads', 'lex_get_lead' then v_subject := 'lead';
    when 'lex_search_contacts', 'lex_get_contact' then v_subject := 'contact';
    when 'lex_search_cases', 'lex_get_case' then v_subject := 'case';
    when 'lex_list_linked_documents' then v_documents := true;
    else return jsonb_build_object('ok', false, 'error', 'forbidden');
  end case;
  v_detail := left(p_operation, 8) = 'lex_get_';

  if jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text) > 1024 then
    return jsonb_build_object('ok', false, 'error', 'invalid_arguments');
  end if;
  if v_documents then
    v_subject := p_args->>'subject';
    if (p_args - array['subject','id','limit','offset']) <> '{}'::jsonb
      or jsonb_typeof(p_args->'subject') is distinct from 'string'
      or v_subject not in ('contact', 'case', 'task') then
      return jsonb_build_object('ok', false, 'error', 'invalid_arguments');
    end if;
  elsif v_detail then
    if (p_args - 'id') <> '{}'::jsonb then return jsonb_build_object('ok', false, 'error', 'invalid_arguments'); end if;
  else
    if (p_args - array['query','limit','offset']) <> '{}'::jsonb
      or (p_args ? 'query' and (jsonb_typeof(p_args->'query') <> 'string' or char_length(p_args->>'query') > 120))
      then return jsonb_build_object('ok', false, 'error', 'invalid_arguments'); end if;
    v_query := lower(trim(coalesce(p_args->>'query', '')));
  end if;
  if v_documents or v_detail then
    if jsonb_typeof(p_args->'id') is distinct from 'string'
      or (p_args->>'id') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then return jsonb_build_object('ok', false, 'error', 'invalid_arguments'); end if;
    v_id := (p_args->>'id')::uuid;
  end if;
  if (p_args ? 'limit' and (jsonb_typeof(p_args->'limit') <> 'number' or (p_args->>'limit') !~ '^[0-9]{1,2}$'))
    or (p_args ? 'offset' and (jsonb_typeof(p_args->'offset') <> 'number' or (p_args->>'offset') !~ '^[0-9]{1,5}$'))
    then return jsonb_build_object('ok', false, 'error', 'invalid_arguments'); end if;
  v_limit := coalesce((p_args->>'limit')::int, case when v_detail then 1 when v_documents then 15 else 20 end);
  v_offset := coalesce((p_args->>'offset')::int, 0);
  if v_limit not between 1 and (case when v_documents then 25 else 50 end)
    or v_offset not between 0 and 10000
    then return jsonb_build_object('ok', false, 'error', 'invalid_arguments'); end if;

  v_required := array[case v_subject when 'lead' then 'leads:read'
    when 'contact' then 'contacts:read' else 'cases:read' end];
  if v_documents then v_required := array_append(v_required, 'documents:read'); end if;
  begin
    v_lease := lex_mcp.oauth_resolve_access(p_access, v_required);
  exception
    when sqlstate 'LM401' then return jsonb_build_object('ok', false, 'error', 'unauthorized');
    when sqlstate 'LM403' then return jsonb_build_object('ok', false, 'error', 'forbidden');
    when sqlstate 'LM429' then return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end;

  if v_documents and v_subject = 'contact' and v_lease.role not in ('owner', 'admin', 'lawyer') then
    return jsonb_build_object('ok', true, 'data', jsonb_build_object('items', '[]'::jsonb, 'nextOffset', null));
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_lease.user_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_lease.user_id::text, true);
  if v_documents and v_subject = 'contact' then
    select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id), '[]'::jsonb) into v_result from (
      select d.id, d.document_type, d.mime_type, d.created_at
      from public.crm_contact_documents d join public.crm_contacts c on c.id = d.contact_id
        and c.firm_id = d.firm_id and c.status <> 'archived'
      where d.firm_id = v_lease.firm_id and d.contact_id = v_id
      -- Contact filenames can themselves contain tax identifiers. Only the type is returned.
      order by d.created_at desc, d.id limit v_limit + 1 offset v_offset
    ) r;
  elsif v_documents then
    select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc, r.id), '[]'::jsonb) into v_result from (
      select d.id, d.case_id, d.category, d.mime_type, d.version, d.updated_at
      from public.crm_case_documents d
      where d.firm_id = v_lease.firm_id and d.case_id is not null
        and public.crm_can_access_case(d.case_id) and public.crm_can_read_case_document(d.storage_path)
        and d.is_current and d.archived_at is null and d.content_status = 'validated'
        and ((v_subject = 'case' and d.case_id = v_id) or (v_subject = 'task' and exists (
          select 1 from public.crm_document_task_links t join public.crm_tasks task on task.id = t.task_id
            and task.firm_id = t.firm_id and task.case_id = t.case_id
          where t.firm_id = d.firm_id and t.case_id = d.case_id and t.task_id = v_id
            and t.document_logical_id = d.logical_document_id
        )))
      order by d.updated_at desc, d.id limit v_limit + 1 offset v_offset
    ) r;
  elsif v_subject = 'lead' then
    select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc, r.id), '[]'::jsonb) into v_result from (
      select o.id, o.reference, o.version, o.title, o.area, o.stage, o.substage, o.priority, o.operational_status, o.updated_at
      from public.crm_opportunities o
      where o.firm_id = v_lease.firm_id and o.archived_at is null
        and (v_id is null or o.id = v_id)
        and (v_query = '' or strpos(lower(concat_ws(' ', o.title, o.reference)), v_query) > 0)
      order by o.updated_at desc, o.id limit v_limit + 1 offset v_offset
    ) r;
  elsif v_subject = 'contact' then
    select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc, r.id), '[]'::jsonb) into v_result from (
      select c.id, c.reference, c.version, c.display_name, c.nature, c.relationship, c.status, c.updated_at,
        case when v_detail then c.email end as email, case when v_detail then c.phone end as phone
      from public.crm_contacts c
      where c.firm_id = v_lease.firm_id and c.status <> 'archived'
        and (v_id is null or c.id = v_id)
        and (v_query = '' or strpos(lower(concat_ws(' ', c.display_name, c.reference)), v_query) > 0)
      order by c.updated_at desc, c.id limit v_limit + 1 offset v_offset
    ) r;
  else
    select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc, r.id), '[]'::jsonb) into v_result from (
      select c.id, c.reference, c.version, c.title, c.area, c.phase, c.general_status, c.operational_status, c.priority, c.updated_at
      from public.crm_cases c
      where c.firm_id = v_lease.firm_id and public.crm_can_access_case(c.id)
        and (v_id is null or c.id = v_id)
        and (v_query = '' or strpos(lower(concat_ws(' ', c.title, c.reference)), v_query) > 0)
      order by c.updated_at desc, c.id limit v_limit + 1 offset v_offset
    ) r;
  end if;
  if v_detail then
    v_result := jsonb_build_object('record', v_result->0);
  else
    v_result := jsonb_build_object('items', v_result - v_limit,
      'nextOffset', case when jsonb_array_length(v_result) > v_limit and v_offset + v_limit <= 10000
                        then v_offset + v_limit else null end);
  end if;
  perform set_config('request.jwt.claims', coalesce(v_previous_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  return jsonb_build_object('ok', true, 'data', v_result);
end;
$$;

revoke all on function lex_mcp.oauth_resolve_access(text,text[]) from public, anon, authenticated, service_role;
revoke all on function public.crm_mcp_oauth_crm_read(text,text,jsonb) from public, anon, authenticated, service_role;

commit;
