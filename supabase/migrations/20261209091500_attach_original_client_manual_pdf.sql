-- A published PDF is immutable, private, and scoped to the same firm as its version.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('crm-client-manuals', 'crm-client-manuals', false, 10485760, array['application/pdf']);

alter table public.crm_client_manual_versions
  add column pdf_path text,
  add constraint crm_client_manual_pdf_path_format check (
    pdf_path is null or pdf_path ~ ('^' || firm_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]pdf$')
  ),
  add constraint crm_client_manual_pdf_path_unique unique (pdf_path);

create policy crm_client_manual_pdf_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'crm-client-manuals'
    and case when name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]pdf$'
      then public.crm_has_firm_role(split_part(name, '/', 1)::uuid, array['owner','admin']::public.crm_member_role[])
      else false end
  );

create policy crm_client_manual_pdf_select on storage.objects
  for select to authenticated using (
    bucket_id = 'crm-client-manuals' and exists (
      select 1 from public.crm_client_manual_versions v
      where v.pdf_path = storage.objects.name and public.crm_is_firm_member(v.firm_id)
    )
  );

create function public.crm_publish_client_manual_pdf(
  target_firm_id uuid, expected_version integer, new_title text, new_pdf_path text
) returns public.crm_client_manual_versions
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  actor uuid := auth.uid();
  saved public.crm_client_manual_versions;
  previous public.crm_client_manual_versions;
begin
  if actor is null or not public.crm_has_firm_role(target_firm_id, array['owner','admin']::public.crm_member_role[])
    then raise exception 'Solo administración puede publicar el manual' using errcode = '42501'; end if;
  perform 1 from public.crm_firms where id = target_firm_id for update;
  select * into previous from public.crm_client_manual_versions
    where firm_id = target_firm_id order by version desc limit 1;
  if previous.pdf_path = new_pdf_path and previous.title = trim(new_title) then return previous; end if;
  if coalesce(previous.version, 0) is distinct from expected_version then
    raise exception 'Ya se publicó otra versión. Recarga antes de guardar' using errcode = '40001';
  end if;
  if nullif(trim(new_title), '') is null or char_length(trim(new_title)) > 120 then
    raise exception 'El título del manual es obligatorio';
  end if;
  if new_pdf_path is null or new_pdf_path !~ ('^' || target_firm_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]pdf$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'crm-client-manuals'
      and o.name = new_pdf_path and o.owner_id = actor::text and o.metadata ->> 'mimetype' = 'application/pdf') then
    raise exception 'No se encontró el PDF de este despacho' using errcode = '22023';
  end if;
  insert into public.crm_client_manual_versions (firm_id,version,title,body,pdf_path,created_by)
  values(target_firm_id,coalesce(previous.version,0)+1,trim(new_title),'Manual adjunto en PDF.',new_pdf_path,actor)
  returning * into saved;
  return saved;
end $$;

revoke all on function public.crm_publish_client_manual_pdf(uuid,integer,text,text) from public, anon;
grant execute on function public.crm_publish_client_manual_pdf(uuid,integer,text,text) to authenticated;
notify pgrst, 'reload schema';
