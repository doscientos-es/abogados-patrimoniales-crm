-- LOCAL disposable DB only. Never run this fixture against a linked or live Supabase project.
begin;
do $$
declare
  actor uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  opportunity uuid := gen_random_uuid();
  assigned uuid := gen_random_uuid();
  unassigned uuid := gen_random_uuid();
  lease uuid := gen_random_uuid();
  old_lease uuid := gen_random_uuid();
  access_token text := 'lex_crm_oauth_access_' || repeat('99',32);
  review uuid;
  rejected uuid;
  result jsonb;
  refused boolean;
begin
  insert into auth.users(id,email) values (actor,'member-review@fixture.invalid'), (owner_id,'owner-review@fixture.invalid');
  insert into public.crm_firms(id,name) values (firm,'Synthetic office');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,actor,'lawyer','active'),(firm,owner_id,'owner','active');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name,email)
    values (contact,firm,'person','lead','Fixture','before@fixture.invalid');
  insert into public.crm_cases(id,firm_id,primary_contact_id,case_number,title,nature,assigned_to)
    values (assigned,firm,contact,921,'Assigned','extrajudicial',actor),
      (unassigned,firm,contact,922,'Unassigned','extrajudicial',owner_id);
  insert into lex_mcp.oauth_issuers(firm_id,issuer_hash) values (firm,decode(repeat('00',32),'hex'));
  insert into lex_mcp.oauth_leases(id,firm_id,user_id,role,lease_hash,expires_at,scopes,crm_actions_consented_at)
    values (lease,firm,actor,'lawyer',decode(repeat('11',32),'hex'),now()+interval '1 day',
        array['contacts:read','contacts:write','cases:read','cases:write','leads:read','leads:write'],now()),
      (old_lease,firm,actor,'lawyer',decode(repeat('22',32),'hex'),now()+interval '1 day',
        array['cases:read'],null);

  insert into lex_mcp.oauth_access(token_hash,lease_id,expires_at)
    values (extensions.digest(access_token,'sha256'),lease,now()+interval '15 minutes');
  result := public.crm_mcp_oauth_prepare_edit(access_token,'contact',contact,1,'{"email":"after@fixture.invalid"}');
  review := (result->>'approvalId')::uuid;
  if review is null or auth.uid() <> owner_id
    or (select email from public.crm_contacts where id=contact) <> 'before@fixture.invalid'
  then raise exception 'Preparing a review must not mutate contact or session'; end if;
  refused := false;
  begin
    perform public.crm_mcp_oauth_prepare_edit(access_token,'case',unassigned,1,'{"title":"Unexpected edit"}');
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'Cannot preview edits to an unassigned case'; end if;

  if not has_function_privilege('authenticated','public.crm_mcp_apply_reviewed_edit(uuid)','execute')
    or has_function_privilege('anon','public.crm_mcp_apply_reviewed_edit(uuid)','execute')
    or not has_function_privilege('anon','public.crm_mcp_oauth_prepare_edit(text,text,uuid,integer,jsonb)','execute') then
    raise exception 'Only a LEX session can apply a reviewed write';
  end if;
  refused := false;
  begin
    perform public.crm_mcp_apply_reviewed_edit(review);
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'Another consenting actor cannot apply review'; end if;

  refused := false;
  begin
    perform public.crm_mcp_get_reviewed_edit(review);
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'Another consenting actor cannot see the edit preview'; end if;

  perform set_config('request.jwt.claim.sub',actor::text,true);
  result := public.crm_mcp_get_reviewed_edit(review);
  if result->'changes' is distinct from '{"email":{"before":"before@fixture.invalid","after":"after@fixture.invalid"}}'::jsonb
    or result->>'recordId' is distinct from contact::text or result->>'expectedVersion' is distinct from '1' then
    raise exception 'Preview must show only the requested before/after fields';
  end if;
  result := public.crm_mcp_apply_reviewed_edit(review);
  if result->>'version' <> '2' or (select email from public.crm_contacts where id=contact) <> 'after@fixture.invalid' then
    raise exception 'Reviewed edit did not apply';
  end if;
  if public.crm_mcp_apply_reviewed_edit(review) <> result or (select version from public.crm_contacts where id=contact) <> 2 then
    raise exception 'Retry applied the patch twice';
  end if;

  refused := false;
  begin
    perform public.crm_mcp_get_reviewed_edit(review);
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'An applied review is no longer available for preview'; end if;

  if not has_function_privilege('authenticated','public.crm_mcp_get_reviewed_edit(uuid)','execute')
    or has_function_privilege('anon','public.crm_mcp_get_reviewed_edit(uuid)','execute')
    or has_function_privilege('service_role','public.crm_mcp_get_reviewed_edit(uuid)','execute') then
    raise exception 'Only a LEX session can see the reviewed edit preview';
  end if;

  insert into lex_mcp.oauth_edit_reviews(lease_id,subject,record_id,expected_version,changes)
    values (lease,'contact',contact,1,'{"email":"stale@fixture.invalid"}') returning id into rejected;
  refused := false;
  begin
    perform public.crm_mcp_apply_reviewed_edit(rejected);
  exception when serialization_failure then refused := true;
  end;
  if not refused then raise exception 'A stale version cannot be applied'; end if;

  refused := false;
  begin
    perform public.crm_mcp_get_reviewed_edit(rejected);
  exception when serialization_failure then refused := true;
  end;
  if not refused then raise exception 'A stale review must ask for a new preview'; end if;

  insert into lex_mcp.oauth_edit_reviews(lease_id,subject,record_id,expected_version,changes)
    values (lease,'contact',contact,2,'{"role":"owner"}') returning id into rejected;
  refused := false;
  begin
    perform public.crm_mcp_apply_reviewed_edit(rejected);
  exception when invalid_parameter_value then refused := true;
  end;
  if not refused then raise exception 'Unexpected or sensitive fields must be denied'; end if;

  insert into public.crm_opportunities(id,firm_id,contact_id,title,operational_status)
    values (opportunity,firm,contact,'Synthetic lead','open');
  insert into lex_mcp.oauth_edit_reviews(lease_id,subject,record_id,expected_version,changes)
    values (lease,'lead',opportunity,1,'{"title":"Reviewed lead","description":"Synthetic review"}') returning id into review;
  result := public.crm_mcp_apply_reviewed_edit(review);
  if result->>'version' <> '2' or not exists (
    select 1 from public.crm_opportunities where id=opportunity and title='Reviewed lead' and description='Synthetic review'
  ) then raise exception 'Reviewed lead edit did not apply'; end if;

  insert into lex_mcp.oauth_edit_reviews(lease_id,subject,record_id,expected_version,changes)
    values (lease,'case',assigned,1,'{"title":"Reviewed case","nextAction":"Synthetic follow-up","phase":"En curso"}') returning id into review;
  result := public.crm_mcp_apply_reviewed_edit(review);
  if result->>'version' <> '2' or not exists (
    select 1 from public.crm_cases where id=assigned and title='Reviewed case' and next_action='Synthetic follow-up' and phase='En curso'
  ) then raise exception 'Reviewed case edit did not apply'; end if;

  for rejected in
    insert into lex_mcp.oauth_edit_reviews(lease_id,subject,record_id,expected_version,changes,expires_at)
    values (lease,'case',unassigned,1,'{"title":"Unexpected edit"}',now()+interval '9 minutes'),
      (old_lease,'case',assigned,1,'{"title":"Old consent"}',now()+interval '9 minutes'),
      (lease,'contact',contact,2,'{"phone":"+34000000000"}',now()-interval '1 minute')
    returning id
  loop
    refused := false;
    begin
      perform public.crm_mcp_apply_reviewed_edit(rejected);
    exception when insufficient_privilege then refused := true;
    end;
    if not refused then raise exception 'Unassigned case, stale review or old consent was accepted'; end if;
  end loop;
end;
$$;
rollback;
