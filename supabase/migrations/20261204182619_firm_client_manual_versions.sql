-- El manual se guarda por despacho. Una publicación no modifica las versiones anteriores.
create table public.crm_client_manual_versions (
  firm_id uuid not null references public.crm_firms(id),
  version integer not null check (version > 0),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  office_phone text not null default '' check (char_length(office_phone) <= 64),
  office_email text not null default '' check (char_length(office_email) <= 254),
  created_by uuid references public.crm_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (firm_id,version)
);
alter table public.crm_client_manual_versions enable row level security;
revoke all on public.crm_client_manual_versions from public, anon, authenticated;
grant select on public.crm_client_manual_versions to authenticated;
create policy crm_client_manual_versions_select on public.crm_client_manual_versions
  for select to authenticated using (public.crm_is_firm_member(firm_id));

create function public.crm_publish_client_manual(
  target_firm_id uuid, expected_version integer, new_title text, new_body text,
  new_office_phone text, new_office_email text
) returns public.crm_client_manual_versions
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  previous public.crm_client_manual_versions;
  actor uuid:=auth.uid();
  saved public.crm_client_manual_versions;
  phone text:=trim(coalesce(new_office_phone,''));
  email text:=trim(coalesce(new_office_email,''));
begin
  if actor is null or not public.crm_has_firm_role(target_firm_id,array['owner','admin']::public.crm_member_role[])
    then raise exception 'Solo administración puede publicar el manual' using errcode='42501'; end if;
  perform 1 from public.crm_firms where id=target_firm_id for update;
  select * into previous from public.crm_client_manual_versions
    where firm_id=target_firm_id order by version desc limit 1;
  if coalesce(previous.version,0) is distinct from expected_version then
    raise exception 'Ya se publicó otra versión. Recarga antes de guardar' using errcode='40001';
  end if;
  if nullif(trim(new_title),'') is null or char_length(trim(new_title))>120
    or nullif(trim(new_body),'') is null or char_length(trim(new_body))>20000 then
    raise exception 'El título y el contenido del manual son obligatorios';
  end if;
  if char_length(phone)>64 or char_length(email)>254 or
    (email<>'' and email !~ '^[^[:space:]@]+@[^[:space:]@.]+([.][^[:space:]@.]+)+$') then
    raise exception 'Revisa el teléfono y el correo de contacto';
  end if;
  if (new_body like '%{telefono_despacho}%' or new_title like '%{telefono_despacho}%') and phone='' then
    raise exception 'Añade el teléfono que debe aparecer en el manual';
  end if;
  if (new_body like '%{email_despacho}%' or new_title like '%{email_despacho}%') and email='' then
    raise exception 'Añade el correo que debe aparecer en el manual';
  end if;
  if previous.title=trim(new_title) and previous.body=trim(new_body)
    and previous.office_phone=phone and previous.office_email=email then return previous; end if;
  insert into public.crm_client_manual_versions(firm_id,version,title,body,office_phone,office_email,created_by)
  values(target_firm_id,coalesce(previous.version,0)+1,trim(new_title),trim(new_body),phone,email,actor)
  returning * into saved;
  return saved;
end $$;

revoke all on function public.crm_publish_client_manual(uuid,integer,text,text,text,text) from public, anon;
grant execute on function public.crm_publish_client_manual(uuid,integer,text,text,text,text) to authenticated;
notify pgrst, 'reload schema';
