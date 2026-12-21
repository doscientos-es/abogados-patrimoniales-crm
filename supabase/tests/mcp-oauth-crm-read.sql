-- Only for disposable Postgres. Does not mint, grant or send any real OAuth access.
begin;
create function pg_temp.assert_crm_scope(ok boolean, message text) returns void language plpgsql
as $$ begin if ok is distinct from true then raise exception 'OAuth CRM regression: %', message; end if; end $$;
do $$
declare
  actor uuid := gen_random_uuid(); manager uuid := gen_random_uuid();
  firm uuid := gen_random_uuid(); other_firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid(); other_contact uuid := gen_random_uuid();
  lead uuid := gen_random_uuid(); other_lead uuid := gen_random_uuid();
  visible_case uuid := gen_random_uuid(); hidden_case uuid := gen_random_uuid(); other_case uuid := gen_random_uuid();
  normal_doc uuid := gen_random_uuid(); restricted_doc uuid := gen_random_uuid(); hidden_doc uuid := gen_random_uuid();
  case_task uuid := gen_random_uuid();
  legacy_access text := 'lex_oauth_access_' || repeat('1',64);
  actor_access text := 'lex_crm_oauth_access_' || repeat('2',64);
  manager_access text := 'lex_crm_oauth_access_' || repeat('3',64);
  partial_access text := 'lex_crm_oauth_access_' || repeat('4',64);
  unconsented_access text := 'lex_crm_oauth_access_' || repeat('5',64);
  legacy_lease uuid; actor_lease uuid; manager_lease uuid; partial_lease uuid;
  result jsonb;
begin
  insert into auth.users(id,email) values (actor,'crm-paralegal@oauth.invalid'), (manager,'crm-owner@oauth.invalid');
  insert into public.crm_firms(id,name) values (firm,'Synthetic office'), (other_firm,'Foreign office');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,actor,'paralegal','active'), (firm,manager,'owner','active'), (other_firm,actor,'owner','active');
  perform set_config('request.jwt.claim.sub', manager::text, true);
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name,email)
    values (contact,firm,'person','lead','Own contact','private@fixture.invalid'),
      (other_contact,other_firm,'person','lead','Other contact','foreign@fixture.invalid');
  insert into public.crm_opportunities(id,firm_id,contact_id,title,description)
    values (lead,firm,contact,'Visible lead','NEVER_RETURN_NARRATIVE'),
      (other_lead,other_firm,other_contact,'Cross-firm lead','NEVER_RETURN_NARRATIVE');
  insert into public.crm_cases(id,firm_id,primary_contact_id,case_number,title,nature,assigned_to)
    values (visible_case,firm,contact,921,'Visible matter','extrajudicial',actor),
      (hidden_case,firm,contact,922,'Hidden matter','extrajudicial',manager),
      (other_case,other_firm,other_contact,923,'Cross-firm matter','extrajudicial',actor);
  insert into public.crm_case_documents(id,logical_document_id,firm_id,case_id,name,original_name,storage_path,mime_type,size_bytes,confidentiality,content_status)
    values (normal_doc,normal_doc,firm,visible_case,'Fixture','NEVER_RETURN_FILENAME.pdf',firm::text || '/private-file1','application/pdf',10,'normal','validated'),
      (restricted_doc,restricted_doc,firm,visible_case,'Check','NEVER_RETURN_FILENAME.pdf',firm::text || '/private-file2','application/pdf',10,'restricted','validated'),
      (hidden_doc,hidden_doc,firm,hidden_case,'Hidden','NEVER_RETURN_FILENAME.pdf',firm::text || '/private-file3','application/pdf',10,'normal','validated');
  insert into public.crm_contact_documents(firm_id,contact_id,document_type,name,original_name,storage_path,mime_type,uploaded_by)
    values (firm,contact,'identification','NEVER_RETURN_TAX_ID','NEVER_RETURN_TAX_ID.pdf',firm::text || '/secret', 'application/pdf',manager);
  insert into public.crm_tasks(id,firm_id,case_id,kind,title,priority)
    values (case_task,firm,visible_case,'task','Explicitly linked task','medium');
  insert into public.crm_document_task_links(firm_id,case_id,document_logical_id,task_id,created_by)
    values (firm,visible_case,normal_doc,case_task,manager);

  insert into lex_mcp.oauth_issuers values (firm,extensions.digest(repeat('a',64),'sha256'));
  insert into lex_mcp.oauth_leases(firm_id,user_id,role,lease_hash,expires_at)
    values (firm,actor,'paralegal',extensions.digest('legacy-regression','sha256'),now()+interval '1 day') returning id into legacy_lease;
  insert into lex_mcp.oauth_leases(firm_id,user_id,role,lease_hash,expires_at,scopes,crm_actions_consented_at)
    values (firm,actor,'paralegal',extensions.digest('actor-regression','sha256'),now()+interval '1 day',
      array['leads:read','contacts:read','cases:read','documents:read'],now()) returning id into actor_lease;
  insert into lex_mcp.oauth_leases(firm_id,user_id,role,lease_hash,expires_at,scopes,crm_actions_consented_at)
    values (firm,manager,'owner',extensions.digest('owner-regression','sha256'),now()+interval '1 day',
      array['contacts:read','documents:read'],now()) returning id into manager_lease;
  insert into lex_mcp.oauth_leases(firm_id,user_id,role,lease_hash,expires_at,scopes,crm_actions_consented_at)
    values (firm,actor,'paralegal',extensions.digest('partial-regression','sha256'),now()+interval '1 day',
      array['cases:read'],now()) returning id into partial_lease;
  insert into lex_mcp.oauth_access(token_hash,lease_id,expires_at)
    values (extensions.digest(legacy_access,'sha256'),legacy_lease,now()+interval '15 minutes'),
      (extensions.digest(actor_access,'sha256'),actor_lease,now()+interval '15 minutes'),
      (extensions.digest(manager_access,'sha256'),manager_lease,now()+interval '15 minutes'),
      (extensions.digest(partial_access,'sha256'),partial_lease,now()+interval '15 minutes'),
      (extensions.digest(unconsented_access,'sha256'),legacy_lease,now()+interval '15 minutes');

  perform pg_temp.assert_crm_scope(has_function_privilege('anon','public.crm_mcp_oauth_crm_read(text,text,jsonb)','execute')
    and not has_function_privilege('authenticated','public.crm_mcp_oauth_crm_read(text,text,jsonb)','execute')
    and not has_function_privilege('service_role','public.crm_mcp_oauth_crm_read(text,text,jsonb)','execute'),'Only the MCP entry point can call the credential-scoped read');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_read(legacy_access,'lex_get_case',jsonb_build_object('id',visible_case))#>>'{data,record,id}'=visible_case::text,'legacy pilot still reads assigned case');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_read(actor_access,'lex_whoami','{}')->>'error'='unauthorized','new token cannot cross into legacy gateway');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(legacy_access,'lex_get_case',jsonb_build_object('id',visible_case))->>'error'='unauthorized','legacy prefix refused');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(unconsented_access,'lex_get_case',jsonb_build_object('id',visible_case))->>'error'='forbidden','v2 prefix alone is not consent');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(partial_access,'lex_search_leads','{}')->>'error'='forbidden','lead read scope required');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(partial_access,'lex_list_linked_documents',jsonb_build_object('subject','case','id',visible_case))->>'error'='forbidden','document scope also required');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(manager_access,'lex_list_linked_documents',jsonb_build_object('subject','case','id',visible_case))->>'error'='forbidden','document scope does not imply case scope');
  result := public.crm_mcp_oauth_crm_read(actor_access,'lex_search_leads','{"query":"VISIBLE","limit":1}');
  perform pg_temp.assert_crm_scope(result#>>'{data,items,0,id}'=lead::text and not (result::text ~ 'description|NEVER_RETURN|Cross-firm'),'tenant + lead summary projection');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_get_lead',jsonb_build_object('id',other_lead))#>'{data,record}'='null','other firm lead hidden even with active membership there');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_get_contact',jsonb_build_object('id',other_contact))#>'{data,record}'='null','other firm contact hidden');
  result := public.crm_mcp_oauth_crm_read(actor_access,'lex_search_contacts','{}');
  perform pg_temp.assert_crm_scope(jsonb_array_length(result#>'{data,items}')=1 and not (result::text ~ 'fixture.invalid|tax_id|bank'),'contact search does not return sensitive fields');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_get_contact',jsonb_build_object('id',contact))#>>'{data,record,email}'='private@fixture.invalid','contact detail includes permitted email');
  result := public.crm_mcp_oauth_crm_read(actor_access,'lex_search_cases','{}');
  perform pg_temp.assert_crm_scope(jsonb_array_length(result#>'{data,items}')=1 and result#>>'{data,items,0,id}'=visible_case::text,'real assignment plus firm filter');
  perform pg_temp.assert_crm_scope(current_setting('request.jwt.claim.sub')=manager::text,'claim state restored after call');

  result := public.crm_mcp_oauth_crm_read(actor_access,'lex_list_linked_documents',jsonb_build_object('subject','case','id',visible_case));
  perform pg_temp.assert_crm_scope(jsonb_array_length(result#>'{data,items}')=1 and result#>>'{data,items,0,id}'=normal_doc::text
    and not (result::text ~ 'private-file|NEVER_RETURN|storage_path'),'document ACL and metadata-only');
  result := public.crm_mcp_oauth_crm_read(actor_access,'lex_list_linked_documents',jsonb_build_object('subject','task','id',case_task));
  perform pg_temp.assert_crm_scope(jsonb_array_length(result#>'{data,items}')=1 and result#>>'{data,items,0,id}'=normal_doc::text,'task returns explicitly linked document');
  result := public.crm_mcp_oauth_crm_read(actor_access,'lex_list_linked_documents',jsonb_build_object('subject','contact','id',contact));
  perform pg_temp.assert_crm_scope(result#>'{data,items}'='[]','paralegal cannot read contact documents');
  result := public.crm_mcp_oauth_crm_read(manager_access,'lex_list_linked_documents',jsonb_build_object('subject','contact','id',contact));
  perform pg_temp.assert_crm_scope(jsonb_array_length(result#>'{data,items}')=1 and not (result::text ~ 'NEVER_RETURN|secret|storage_path'),'owner can read contact metadata safely');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_list_linked_documents',jsonb_build_object('subject','lead','id',lead))->>'error'='invalid_arguments','never infer a lead-document link');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_search_cases','{"offset":10001}')->>'error'='invalid_arguments','offset is bounded');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_get_case',jsonb_build_object('id',visible_case,'firmId',other_firm))->>'error'='invalid_arguments','actor or tenant inputs cannot be supplied');
  update public.crm_cases set assigned_to=manager where id=visible_case;
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_get_case',jsonb_build_object('id',visible_case))#>'{data,record}'='null','changes to assignment apply without reconnect');
  update lex_mcp.oauth_access set window_count=120 where token_hash=extensions.digest(actor_access,'sha256');
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_search_cases','{}')->>'error'='rate_limited','atomic shared rate bucket');
  update public.crm_firm_members set role='lawyer' where firm_id=firm and user_id=actor;
  perform pg_temp.assert_crm_scope(public.crm_mcp_oauth_crm_read(actor_access,'lex_search_cases','{}')->>'error'='unauthorized','role change invalidates token');
end;
$$;
rollback;
