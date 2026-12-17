-- LOCAL disposable DB only. Never run this fixture against a linked or live Supabase project.
begin;
create function pg_temp.assert_oauth(ok boolean, message text) returns void language plpgsql
as $$ begin if ok is distinct from true then raise exception 'OAuth regression: %', message; end if; end $$;
do $$
declare
  actor uuid := gen_random_uuid(); owner_id uuid := gen_random_uuid(); outsider uuid := gen_random_uuid();
  firm uuid := gen_random_uuid(); foreign_firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid(); foreign_contact uuid := gen_random_uuid();
  assigned uuid := gen_random_uuid(); unassigned uuid := gen_random_uuid(); foreign_case uuid := gen_random_uuid();
  secret text := repeat('a',64);
  lease jsonb; access text; refreshed text; result jsonb;
  saved_claims text; saved_sub text;
begin
  insert into auth.users(id,email) values
    (actor, 'actor@oauth.invalid'), (owner_id,'owner@oauth.invalid'), (outsider,'outsider@oauth.invalid');
  insert into public.crm_firms(id,name) values (firm,'Synthetic office'), (foreign_firm,'Foreign office');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,actor,'paralegal','active'), (firm,owner_id,'owner','active'),
      (foreign_firm,outsider,'owner','active');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name)
    values (contact,firm,'person','lead','Synthetic contact'),(foreign_contact,foreign_firm,'person','lead','Foreign contact');
  insert into public.crm_cases(id,firm_id,primary_contact_id,case_number,title,nature,assigned_to)
    values (assigned,firm,contact,901,'Never return title','extrajudicial',actor),
      (unassigned,firm,contact,902,'Unassigned','extrajudicial',owner_id),
      (foreign_case,foreign_firm,foreign_contact,903,'Foreign case','extrajudicial',actor);

  perform pg_temp.assert_oauth(not has_function_privilege('anon','public.crm_mcp_oauth_create_lease(uuid,text,integer)','execute'), 'anonymous cannot issue consent');
  perform pg_temp.assert_oauth(not has_table_privilege('anon','lex_mcp.oauth_leases','select'), 'anonymous cannot read hashes');
  perform pg_temp.assert_oauth(not has_table_privilege('authenticated','lex_mcp.oauth_issuers','select'), 'member cannot read issuer hash');
  perform pg_temp.assert_oauth(not has_table_privilege('authenticated','lex_mcp.oauth_access','insert'), 'member cannot create read token');
  perform set_config('request.jwt.claim.sub', actor::text, true);
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_create_lease(firm,secret,30) is null,'disabled by default');
  insert into lex_mcp.oauth_issuers values (firm, extensions.digest(secret,'sha256'));
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_create_lease(firm,repeat('b',64),30) is null,'malformed authority');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_create_lease(firm,secret,31) is null,'no consent above 30 days');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_create_lease(foreign_firm,secret,30) is null,'other firm denied');
  lease := public.crm_mcp_oauth_create_lease(firm,secret,30);
  perform pg_temp.assert_oauth((lease->>'expiresAt')::timestamptz = now()+interval '720 hours','fixed absolute expiry');
  perform pg_temp.assert_oauth(not exists(select 1 from lex_mcp.oauth_leases where encode(lease_hash,'hex')=lease->>'lease'),'no plaintext lease');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,owner_id,firm,null) is null,'lease only works for consenting user');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,foreign_firm,null) is null,'lease only works for consenting firm');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('d',64)) is null,'initial code exchange mandatory');
  result := public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,null);
  access := result->>'access';
  perform pg_temp.assert_oauth((result->>'expiresAt')::timestamptz = now() + interval '15 minutes', 'only 15 minutes per read capability');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,null) is null,'initial code cannot be redeemed twice');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(lease->>'lease','lex_whoami','{}')->>'error' = 'unauthorized','lease cannot read');
  perform pg_temp.assert_oauth(public.crm_mcp_read(access,'lex_whoami')->>'error' = 'unauthorized','OAuth token cannot use PAT endpoint');
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  saved_claims := current_setting('request.jwt.claims'); saved_sub := current_setting('request.jwt.claim.sub');
  result := public.crm_mcp_oauth_read(access,'lex_search_cases','{"query":""}');
  perform pg_temp.assert_oauth(jsonb_array_length(result#>'{data,items}') = 1 and result#>>'{data,items,0,id}' = assigned::text,'only current case ACL');
  perform pg_temp.assert_oauth(not (result::text ~ 'title|secret|current_position|next_action|assigned_to'),'exact read projection');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_list_case_documents','{}')->>'error' = 'forbidden','no documents');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_search_cases','{"query":"Never"}')->>'error' = 'invalid_arguments','no free-text query');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_get_case',jsonb_build_object('id',unassigned))#>'{data,record}' = 'null'::jsonb,'same-firm unassigned case inaccessible');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_get_case',jsonb_build_object('id',foreign_case))#>'{data,record}' = 'null'::jsonb,'assignment does not bypass tenant isolation');
  perform pg_temp.assert_oauth(current_setting('request.jwt.claims') = saved_claims and current_setting('request.jwt.claim.sub') = saved_sub,'claims restored');

  -- One still-valid access token observes the reassignment. Consent and refresh do not restore access.
  update public.crm_cases set assigned_to=owner_id where id=assigned;
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'ok'='true','same access still authenticates');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_get_case',jsonb_build_object('id',assigned))#>'{data,record}' = 'null'::jsonb,'live reassignment');
  refreshed := public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('d',64))->>'access';
  perform pg_temp.assert_oauth(refreshed <> access,'internal read secret rotates');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(refreshed,'lex_get_case',jsonb_build_object('id',assigned))#>'{data,record}' = 'null'::jsonb,'refresh cannot restore removed assignment');
  perform pg_temp.assert_oauth((select expires_at from lex_mcp.oauth_leases where lease_hash = extensions.digest(lease->>'lease','sha256')) =(lease->>'expiresAt')::timestamptz,'refresh does not extend lease');

  update auth.users set banned_until=now()+interval '1 day' where id=actor;
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'error'='unauthorized','banned account denied in existing token');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('e',64)) is null,'banned account cannot refresh');
  update auth.users set banned_until=null where id=actor;
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform pg_temp.assert_oauth(not public.crm_mcp_oauth_revoke(firm,actor),'other firm cannot revoke');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('d',64)) is null,'used refresh proof is refused');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(refreshed,'lex_whoami','{}')->>'error'='unauthorized','refresh replay invalidates issued access');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('e',64)) is null,'refresh replay invalidates consent');

  perform set_config('request.jwt.claim.sub', actor::text, true);
  lease := public.crm_mcp_oauth_create_lease(firm,secret,1);
  perform pg_temp.assert_oauth((lease->>'expiresAt')::timestamptz=now()+interval '24 hours','configured shorter lifetime');
  access := public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,null)->>'access';
  update lex_mcp.oauth_access set expires_at=now() where token_hash=extensions.digest(access,'sha256');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'error'='unauthorized','expired access token refused');
  access := public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('f',64))->>'access';
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'ok'='true','refresh runs after access token expires');
  update public.crm_firm_members set status='disabled' where firm_id=firm and user_id=actor;
  update public.crm_firm_members set status='active' where firm_id=firm and user_id=actor;
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'error'='unauthorized','re-enabled member must grant consent again');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('e',64)) is null,'disabled membership invalidates refresh');

  lease := public.crm_mcp_oauth_create_lease(firm,secret,30);
  access := public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,null)->>'access';
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_revoke(firm),'self disconnect permitted');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'error'='unauthorized','disconnect invalidates access');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('e',64)) is null,'disconnect invalidates refresh');

  lease := public.crm_mcp_oauth_create_lease(firm,secret,30);
  access := public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,null)->>'access';
  update lex_mcp.oauth_leases set created_at=now()-interval '2 days', expires_at=now()-interval '1 day'
    where lease_hash=extensions.digest(lease->>'lease','sha256');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_read(access,'lex_whoami','{}')->>'error'='unauthorized','absolute expiry invalidates even otherwise-valid access');
  perform pg_temp.assert_oauth(public.crm_mcp_oauth_exchange(lease->>'lease',secret,actor,firm,repeat('e',64)) is null,'no sliding past absolute expiry');
end
$$;
rollback;
