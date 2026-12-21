begin;

create table lex_mcp.oauth_case_uploads (
  firm_id uuid not null,
  case_id uuid not null,
  user_id uuid not null,
  file_hash bytea not null check (octet_length(file_hash) = 32),
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  document_id uuid not null unique references public.crm_case_documents(id) on delete cascade,
  primary key (firm_id, case_id, user_id, file_hash)
);
alter table lex_mcp.oauth_case_uploads enable row level security;
revoke all on lex_mcp.oauth_case_uploads from public, anon, authenticated, service_role;

create function lex_mcp.oauth_case_upload_access(p_access text, p_case uuid)
returns lex_mcp.oauth_leases language plpgsql set search_path = '' as $$
declare
  v_lease lex_mcp.oauth_leases;
begin
  v_lease := lex_mcp.oauth_resolve_access(p_access, array['cases:read','documents:write']);
  perform set_config('request.jwt.claim.sub', v_lease.user_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',v_lease.user_id,'role','authenticated')::text, true);
  if not exists (
    select 1 from public.crm_cases c where c.id = p_case and c.firm_id = v_lease.firm_id
    and public.crm_can_access_case(c.id)
  ) then raise exception 'Case unavailable' using errcode = '42501'; end if;
  return v_lease;
end;
$$;

-- Service-role RPCs are used only by the import Edge Function. Each call also
-- has to present the scoped OAuth token and be authorized for the exact case.
create function public.crm_mcp_check_case_upload(p_access text, p_case uuid)
returns boolean language plpgsql security definer
set search_path = '' as $$
declare
  v_previous_claims text := current_setting('request.jwt.claims', true);
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
  perform lex_mcp.oauth_case_upload_access(p_access, p_case);
  perform set_config('request.jwt.claims', coalesce(v_previous_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  return true;
end;
$$;

create function public.crm_mcp_prepare_case_upload(
  p_access text, p_case uuid, p_file_id text, p_name text, p_mime text, p_size bigint, p_checksum text
) returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  v_lease lex_mcp.oauth_leases;
  v_document public.crm_case_documents;
  v_hash bytea;
  v_prior_checksum text;
  v_previous_claims text := current_setting('request.jwt.claims', true);
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
  if p_file_id is null or p_file_id !~ '^file[-_][A-Za-z0-9_-]{1,160}$'
    or p_checksum is null or p_checksum !~ '^[0-9a-f]{64}$'
    or p_name is null or char_length(p_name) not between 1 and 200
    or p_name ~ '[[:cntrl:]]' or strpos(p_name, '/') > 0 or strpos(p_name, chr(92)) > 0
    or p_size is null or p_size not between 1 and 26214400
    or p_mime is null or p_mime not in (
      'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'image/jpeg', 'image/png'
    )
  then raise exception 'Invalid attachment' using errcode = '22023'; end if;
  v_lease := lex_mcp.oauth_case_upload_access(p_access, p_case);
  v_hash := extensions.digest(p_file_id, 'sha256');
  perform pg_advisory_xact_lock(hashtextextended(v_lease.firm_id::text || p_case::text ||
    v_lease.user_id::text || encode(v_hash, 'hex'), 0));

  select u.checksum, u.document_id into v_prior_checksum, v_document.id
  from lex_mcp.oauth_case_uploads u
  where u.firm_id = v_lease.firm_id and u.case_id = p_case
    and u.user_id = v_lease.user_id and u.file_hash = v_hash;

  if found then
    if v_prior_checksum <> p_checksum then raise exception 'Attachment changed' using errcode = '22023'; end if;
    select d.* into strict v_document from public.crm_case_documents d where d.id = v_document.id;
    if v_document.archived_at is not null or v_document.content_status not in ('pending','validated') then
      raise exception 'Attachment unavailable' using errcode = '42501';
    end if;
  else
    v_document := public.crm_create_case_document(
      v_lease.firm_id, p_case, null, 'General', p_name, p_mime, p_size, 'confidential'
    );
    insert into lex_mcp.oauth_case_uploads values (v_lease.firm_id,p_case,v_lease.user_id,v_hash,p_checksum,v_document.id);
  end if;
  perform set_config('request.jwt.claims', coalesce(v_previous_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  return jsonb_build_object('documentId', v_document.id, 'path', v_document.storage_path,
    'uploaded', v_document.content_status = 'validated');
end;
$$;

create function public.crm_mcp_finish_case_upload(p_access text, p_case uuid, p_document uuid, p_checksum text)
returns boolean language plpgsql security definer
set search_path = '' as $$
declare
  v_lease lex_mcp.oauth_leases;
  v_document public.crm_case_documents;
  v_previous_claims text := current_setting('request.jwt.claims', true);
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
  v_lease := lex_mcp.oauth_case_upload_access(p_access, p_case);
  select d.* into v_document from lex_mcp.oauth_case_uploads u
    join public.crm_case_documents d on d.id = u.document_id and d.firm_id = u.firm_id and d.case_id = u.case_id
    where u.firm_id = v_lease.firm_id and u.case_id = p_case and u.user_id = v_lease.user_id
      and u.document_id = p_document and u.checksum = p_checksum and d.archived_at is null
    for update of d;
  if not found then raise exception 'Attachment unavailable' using errcode = '42501'; end if;
  if v_document.content_status <> 'validated' then
    v_document := public.crm_finalize_document_version(v_document.id, p_checksum);
  end if;
  perform set_config('request.jwt.claims', coalesce(v_previous_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  return v_document.checksum_sha256 = p_checksum;
end;
$$;

revoke all on function lex_mcp.oauth_case_upload_access(text,uuid),
  public.crm_mcp_check_case_upload(text,uuid), public.crm_mcp_prepare_case_upload(text,uuid,text,text,text,bigint,text),
  public.crm_mcp_finish_case_upload(text,uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.crm_mcp_check_case_upload(text,uuid),
  public.crm_mcp_prepare_case_upload(text,uuid,text,text,text,bigint,text),
  public.crm_mcp_finish_case_upload(text,uuid,uuid,text) to service_role;
commit;
