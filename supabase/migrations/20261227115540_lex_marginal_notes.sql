begin;

-- Keep complete, append-only snapshots so the same records serve both the
-- current case sheet and the history. Access follows the existing case scope.
create table public.crm_marginal_note_versions (
  note_id uuid not null,
  version integer not null check (version > 0),
  case_id uuid not null references public.crm_cases(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 240),
  content text not null check (char_length(btrim(content)) between 1 and 20000),
  -- Keep the reference when the source is archived. Opening the document
  -- still goes through the document's own authorization.
  source_document_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  changed_by uuid not null,
  changed_at timestamptz not null default now(),
  primary key (note_id, version)
);

create index crm_marginal_note_versions_case_idx
  on public.crm_marginal_note_versions (case_id, note_id, version desc);

alter table public.crm_marginal_note_versions enable row level security;
revoke all on public.crm_marginal_note_versions from public, anon, authenticated;
grant select on public.crm_marginal_note_versions to authenticated;
create policy crm_marginal_note_versions_read on public.crm_marginal_note_versions
  for select to authenticated using (public.crm_can_access_case(case_id));

create view public.crm_marginal_notes with (security_invoker = true) as
select distinct on (note_id)
  note_id, version, case_id, title, content, source_document_id,
  created_by, created_at, changed_by, changed_at
from public.crm_marginal_note_versions
order by note_id, version desc;

revoke all on public.crm_marginal_notes from public, anon, authenticated;
grant select on public.crm_marginal_notes to authenticated;

create function public.crm_save_marginal_note(
  p_case_id uuid, p_note_id uuid, p_expected_version integer,
  p_title text, p_content text, p_source_document_id uuid default null
) returns public.crm_marginal_note_versions
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  current_note public.crm_marginal_note_versions;
  previous_write public.crm_marginal_note_versions;
  saved public.crm_marginal_note_versions;
  cleaned_title text := btrim(p_title);
  cleaned_content text := btrim(p_content);
  target_firm uuid;
begin
  if actor is null or p_case_id is null or not public.crm_can_access_case(p_case_id) then
    raise exception 'Expediente no disponible' using errcode = '42501';
  end if;
  if p_note_id is null or p_expected_version is null or p_expected_version not between 0 and 2147483646
    or cleaned_title is null or char_length(cleaned_title) not between 1 and 240
    or cleaned_content is null or char_length(cleaned_content) not between 1 and 20000 then
    raise exception 'Revisa el título y el contenido de la nota' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_note_id::text, 0));
  select * into current_note from public.crm_marginal_note_versions
    where note_id = p_note_id order by version desc limit 1;

  select firm_id into target_firm from public.crm_cases where id = p_case_id;

  if current_note.note_id is not null then
    if current_note.case_id <> p_case_id or (current_note.created_by <> actor
      and not public.crm_has_firm_role(target_firm, array['owner', 'admin']::public.crm_member_role[])) then
      raise exception 'Nota no disponible' using errcode = '42501';
    end if;
    select * into previous_write from public.crm_marginal_note_versions
      where note_id = p_note_id and version = p_expected_version + 1 and changed_by = actor;
    if found and previous_write.title = cleaned_title and previous_write.content = cleaned_content
      and previous_write.source_document_id is not distinct from p_source_document_id then
      return previous_write;
    end if;
  end if;

  if p_expected_version <> coalesce(current_note.version, 0) then
    raise exception 'La nota ha cambiado. Consulta la versión actual antes de guardar.' using errcode = '40001';
  end if;

  if p_source_document_id is not null
    and p_source_document_id is distinct from current_note.source_document_id
    and not exists (
      select 1 from public.crm_case_documents d
      where d.id = p_source_document_id and d.case_id = p_case_id and d.firm_id = target_firm
        and public.crm_can_read_case_document(d.storage_path)
    ) then
    raise exception 'Documento de origen no disponible' using errcode = '42501';
  end if;

  insert into public.crm_marginal_note_versions (
    note_id, version, case_id, title, content, source_document_id, created_by, created_at, changed_by
  ) values (
    p_note_id, p_expected_version + 1, p_case_id, cleaned_title, cleaned_content, p_source_document_id,
    coalesce(current_note.created_by, actor), coalesce(current_note.created_at, now()), actor
  ) returning * into saved;
  return saved;
end;
$$;

revoke all on function public.crm_save_marginal_note(uuid, uuid, integer, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.crm_save_marginal_note(uuid, uuid, integer, text, text, uuid)
  to authenticated;

commit;
