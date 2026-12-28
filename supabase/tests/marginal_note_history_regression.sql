-- Run on a disposable migrated fixture database only.
begin;

do $$
declare
  author_id uuid := gen_random_uuid();
  supervisor_id uuid := gen_random_uuid();
  colleague_id uuid := gen_random_uuid();
  firm_id uuid := gen_random_uuid();
  contact_id uuid := gen_random_uuid();
  assigned_id uuid := gen_random_uuid();
  other_case_id uuid := gen_random_uuid();
  source_id uuid := gen_random_uuid();
  foreign_source_id uuid := gen_random_uuid();
  fixture_note_id uuid := gen_random_uuid();
  saved public.crm_marginal_note_versions;
begin
  insert into auth.users(id,email) values
    (author_id,author_id::text||'@fixture.invalid'),
    (supervisor_id,supervisor_id::text||'@fixture.invalid'),
    (colleague_id,colleague_id::text||'@fixture.invalid');
  insert into public.crm_firms(id,name) values (firm_id,'Oficina de pruebas');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm_id,author_id,'lawyer','active'),(firm_id,supervisor_id,'owner','active'),
      (firm_id,colleague_id,'lawyer','active');
  perform set_config('request.jwt.claim.sub',supervisor_id::text,true);
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name)
    values (contact_id,firm_id,'person','lead','Contacto de prueba');
  insert into public.crm_cases(id,firm_id,primary_contact_id,case_number,title,nature,assigned_to)
    values (assigned_id,firm_id,contact_id,924,'Asignado','extrajudicial',author_id),
      (other_case_id,firm_id,contact_id,925,'Otro expediente','extrajudicial',colleague_id);
  insert into public.crm_case_documents (
    id, logical_document_id, firm_id, case_id, name, original_name,
    storage_path, mime_type, size_bytes, content_status
  ) values (
    source_id, source_id, firm_id, assigned_id, 'Fuente', 'fuente.pdf',
    firm_id::text || '/fuente.pdf', 'application/pdf', 10, 'validated'
  ), (
    foreign_source_id, foreign_source_id, firm_id, other_case_id, 'Otra fuente', 'otra.pdf',
    firm_id::text || '/otra.pdf', 'application/pdf', 10, 'validated'
  );

  perform set_config('request.jwt.claim.sub',author_id::text,true);
  execute 'set local role authenticated';

  begin
    perform public.crm_save_marginal_note(assigned_id,fixture_note_id,0,'Título','Contenido',foreign_source_id);
    raise exception 'Another case source was accepted';
  exception when insufficient_privilege then null;
  end;

  saved := public.crm_save_marginal_note(assigned_id,fixture_note_id,0,'Título','Valoración inicial',source_id);
  if saved.version <> 1 or saved.created_by <> author_id or saved.source_document_id <> source_id then
    raise exception 'Original note was not persisted correctly';
  end if;
  saved := public.crm_save_marginal_note(assigned_id,fixture_note_id,0,'Título','Valoración inicial',source_id);
  if saved.version <> 1 or (select count(*) from public.crm_marginal_note_versions n where n.note_id=fixture_note_id) <> 1 then
    raise exception 'Creation replay added a version';
  end if;

  perform public.crm_save_marginal_note(assigned_id,fixture_note_id,1,'Título','Valoración posterior',source_id);
  saved := public.crm_save_marginal_note(assigned_id,fixture_note_id,1,'Título','Valoración posterior',source_id);
  if saved.version <> 2 then raise exception 'Update replay did not return the same version'; end if;
  if (select content from public.crm_marginal_notes n where n.note_id=fixture_note_id) <> 'Valoración posterior'
    or (select content from public.crm_marginal_note_versions n where n.note_id=fixture_note_id and version=1) <> 'Valoración inicial' then
    raise exception 'Current view or immutable history is incorrect';
  end if;

  begin
    update public.crm_marginal_note_versions set content='Altered' where note_id=fixture_note_id;
    raise exception 'Direct history update was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_save_marginal_note(assigned_id,fixture_note_id,1,'Edición obsoleta','Incorrecto',source_id);
    raise exception 'Stale update succeeded';
  exception when serialization_failure then null;
  end;

  perform set_config('request.jwt.claim.sub',colleague_id::text,true);
  if exists (select 1 from public.crm_marginal_notes n where n.note_id=fixture_note_id)
    or exists (select 1 from public.crm_marginal_note_versions n where n.note_id=fixture_note_id) then
    raise exception 'Case history or current note was exposed to an unassigned colleague';
  end if;
  begin
    perform public.crm_save_marginal_note(assigned_id,fixture_note_id,2,'Edición ajena','Incorrecto');
    raise exception 'Unassigned colleague could save the note';
  exception when insufficient_privilege then null;
  end;

  execute 'reset role';
  update public.crm_case_documents set archived_at=now() where id=source_id;
  perform set_config('request.jwt.claim.sub',supervisor_id::text,true);
  execute 'set local role authenticated';
  saved := public.crm_save_marginal_note(assigned_id,fixture_note_id,2,'Acuerdo','Valoración final',source_id);
  if saved.version <> 3 or saved.changed_by <> supervisor_id or saved.created_by <> author_id
    or saved.source_document_id <> source_id then
    raise exception 'Supervisor edit did not preserve authorship and the archived source';
  end if;
end;
$$;

rollback;
