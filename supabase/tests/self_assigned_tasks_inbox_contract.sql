-- Run with a database-administrator connection after all migrations.
-- PR #19 (20261209093000) removed the automatic capture: a self-assigned
-- linked task is a case/lead task, not an Inbox item. The personal Inbox
-- only lists unresolved, unlinked captures. This test guards that contract:
-- no trigger may reintroduce the automatic capture, and creating a
-- self-assigned linked task must not create an inbox item.
do $$
declare
  trigger_definition text;
  firm uuid := gen_random_uuid();
  author uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  case_id uuid;
begin
  select pg_get_triggerdef(t.oid) into trigger_definition
  from pg_trigger t
  where t.tgrelid = 'public.crm_tasks'::regclass
    and t.tgname = 'crm_tasks_self_assigned_inbox'
    and not t.tgisinternal;
  if trigger_definition is not null then
    raise exception 'El trigger de captura automática volvió a existir';
  end if;

  insert into auth.users(id, email) values (author, author::text || '@test.invalid');
  insert into public.crm_firms(id, name) values (firm, 'Contrato Inbox');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
  values (firm, author, 'owner', 'active');
  perform set_config('request.jwt.claim.sub', author::text, true);
  insert into public.crm_contacts(id, firm_id, nature, relationship, display_name)
  values (contact, firm, 'person', 'client', 'Fixture');
  insert into public.crm_cases(firm_id, primary_contact_id, title, nature)
  values (firm, contact, 'Expediente propio', 'extrajudicial') returning id into case_id;
  perform public.crm_create_task(firm, case_id, null, 'task', 'Tarea autoasignada', '', 'medium', null, null, author);
  if exists (select 1 from public.crm_task_inbox_items where firm_id = firm) then
    raise exception 'Una tarea autoasignada vinculada entró en el Inbox';
  end if;
end;
$$;
