-- Disposable database only. The transaction rolls back every fixture.
begin;
do $$
declare
  actor uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  other_firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  other_contact uuid := gen_random_uuid();
  lease uuid;
  active_access text := 'lex_crm_oauth_access_' || repeat('1',64);
  result jsonb;
begin
  insert into auth.users(id,email) values (actor,'lead-count@fixture.invalid');
  insert into public.crm_firms(id,name) values (firm,'Own firm'), (other_firm,'Other firm');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,actor,'owner','active'), (other_firm,actor,'owner','active');
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name)
    values (contact,firm,'person','lead','Own contact'), (other_contact,other_firm,'person','lead','Other contact');

  insert into lex_mcp.oauth_issuers(firm_id,issuer_hash) values (firm,decode(repeat('00',32),'hex'));
  insert into lex_mcp.oauth_leases(firm_id,user_id,role,lease_hash,expires_at,scopes,crm_actions_consented_at)
    values (firm,actor,'owner',decode(repeat('11',32),'hex'),now()+interval '1 day',
      array['leads:read'],now()) returning id into lease;
  insert into lex_mcp.oauth_access(token_hash,lease_id,expires_at)
    values (extensions.digest(active_access,'sha256'),lease,now()+interval '15 minutes');

  result := public.crm_mcp_oauth_count_leads(active_access);
  if result is distinct from '{"ok":true,"data":{"firmTotal":0,"assignedToMe":0,"byStage":[]}}'::jsonb then
    raise exception 'Unexpected totals for an empty firm';
  end if;

  insert into public.crm_opportunities(firm_id,contact_id,title,assigned_to,stage,archived_at,archived_by,archive_reason)
    values (firm,contact,'Mine',actor,'entry',null,null,null),
      (firm,contact,'Unassigned',null,'quote',null,null,null),
      (firm,contact,'Archived',actor,'entry',now(),actor,'Fixture'),
      (other_firm,other_contact,'Outside the authorized firm',actor,'entry',null,null,null);

  result := public.crm_mcp_oauth_count_leads(active_access);
  if result is distinct from '{
    "ok":true,"data":{"firmTotal":2,"assignedToMe":1,"byStage":[
      {"stage":"entry","firmTotal":1,"assignedToMe":1},
      {"stage":"quote","firmTotal":1,"assignedToMe":0}
    ]}
  }'::jsonb then raise exception 'Count must match the consented firm and exclude archived leads'; end if;

  if has_function_privilege('anon','public.crm_mcp_oauth_count_leads(text)','execute')
    or has_function_privilege('authenticated','public.crm_mcp_oauth_count_leads(text)','execute')
    or has_function_privilege('service_role','public.crm_mcp_oauth_count_leads(text)','execute') then
    raise exception 'The count must stay private until the expanded transport is enabled';
  end if;

  update lex_mcp.oauth_access set window_count = 120 where token_hash = extensions.digest(active_access,'sha256');
  if public.crm_mcp_oauth_count_leads(active_access)->>'error' is distinct from 'rate_limited' then
    raise exception 'The CRM OAuth rate limit must apply';
  end if;

  update lex_mcp.oauth_leases set scopes = array['cases:read'] where id = lease;
  if public.crm_mcp_oauth_count_leads(active_access)->>'error' is distinct from 'forbidden' then
    raise exception 'The cases scope must not authorize lead counts';
  end if;

  update lex_mcp.oauth_leases set revoked_at = now() where id = lease;
  if public.crm_mcp_oauth_count_leads(active_access)->>'error' is distinct from 'unauthorized' then
    raise exception 'The count must respect revocation';
  end if;
end;
$$;
rollback;
