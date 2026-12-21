begin;
do $$
declare
  actor uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  own_case uuid := gen_random_uuid();
  hidden_case uuid := gen_random_uuid();
  issuer text := repeat('a',64);
  file_hash text := repeat('b',64);
  lease text;
  access_token text;
  prepared jsonb;
  document uuid;
  refused boolean;
begin
  insert into auth.users(id,email) values (actor,'upload-member@fixture.invalid'), (owner_id,'upload-owner@fixture.invalid');
  insert into public.crm_firms(id,name) values (firm,'Synthetic office');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,actor,'lawyer','active'),(firm,owner_id,'owner','active');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name) values (contact,firm,'person','lead','Fixture');
  insert into public.crm_cases(id,firm_id,primary_contact_id,case_number,title,nature,assigned_to)
    values (own_case,firm,contact,921,'Assigned','extrajudicial',actor),
      (hidden_case,firm,contact,922,'Hidden','extrajudicial',owner_id);
  insert into lex_mcp.oauth_issuers values (firm,extensions.digest(issuer,'sha256'));
  perform set_config('request.jwt.claim.sub',actor::text,true);

  lease := public.crm_mcp_oauth_create_crm_lease(firm,issuer,1,false)->>'lease';
  if lease is null or public.crm_mcp_oauth_exchange(lease,issuer,actor,firm,null) is not null then
    raise exception 'An expanded lease must not work on the legacy endpoint';
  end if;
  access_token := public.crm_mcp_oauth_exchange_crm(lease,issuer,actor,firm,null)->>'access';
  if public.crm_mcp_oauth_count_leads(access_token)#>>'{data,firmTotal}' is distinct from '0' then
    raise exception 'Fresh expanded access must authorize the lead count';
  end if;
  refused := false;
  begin
    perform public.crm_mcp_check_case_upload(access_token,own_case);
  exception when sqlstate 'LM403' then refused := true;
  end;
  if not refused then raise exception 'File permission must be separately consented'; end if;

  lease := public.crm_mcp_oauth_create_crm_lease(firm,issuer,1,true)->>'lease';
  access_token := public.crm_mcp_oauth_exchange_crm(lease,issuer,actor,firm,null)->>'access';
  if public.crm_mcp_oauth_exchange_crm(lease,issuer,actor,firm,null) is not null then
    raise exception 'Expanded lease code cannot be redeemed twice';
  end if;

  refused := false;
  begin
    perform public.crm_mcp_check_case_upload(access_token,hidden_case);
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'No upload to a case outside the current ACL'; end if;
  if public.crm_mcp_check_case_upload(access_token,own_case) is not true then
    raise exception 'Eligible case upload must be accepted';
  end if;

  prepared := public.crm_mcp_prepare_case_upload(access_token,own_case,'file_example','Fixture.pdf','application/pdf',8,file_hash);
  document := (prepared->>'documentId')::uuid;
  if document is null or prepared->>'uploaded' is distinct from 'false' then raise exception 'Pending reservation was not created'; end if;
  if prepared is distinct from public.crm_mcp_prepare_case_upload(access_token,own_case,'file_example','Fixture.pdf','application/pdf',8,file_hash) then
    raise exception 'Retry must reuse the pending document';
  end if;
  if not public.crm_mcp_finish_case_upload(access_token,own_case,document,file_hash) then raise exception 'Finalize failed'; end if;
  if not exists (select 1 from public.crm_case_documents where id = document and case_id = own_case
      and confidentiality = 'confidential' and created_by = actor and content_status = 'validated' and checksum_sha256 = file_hash) then
    raise exception 'Finalized upload must be attributed to the actor and confidential';
  end if;
  if public.crm_mcp_prepare_case_upload(access_token,own_case,'file_example','Fixture.pdf','application/pdf',8,file_hash)->>'uploaded' is distinct from 'true'
    or (select count(*) from public.crm_case_documents where case_id = own_case) <> 1 then
    raise exception 'Retry must return the same completed document';
  end if;

  refused := false;
  begin
    perform public.crm_mcp_prepare_case_upload(access_token,own_case,'file_example','Fixture.pdf','application/pdf',8,repeat('c',64));
  exception when invalid_parameter_value then refused := true;
  end;
  if not refused then raise exception 'An existing attachment cannot silently change its contents'; end if;
  if has_function_privilege('anon','public.crm_mcp_check_case_upload(text,uuid)','execute')
    or has_function_privilege('authenticated','public.crm_mcp_finish_case_upload(text,uuid,uuid,text)','execute')
    or not has_function_privilege('service_role','public.crm_mcp_check_case_upload(text,uuid)','execute') then
    raise exception 'The storage import RPCs must be restricted to the Edge service';
  end if;
end;
$$;
rollback;
