-- Run in a disposable database after applying migrations. All data rolls back.
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  recipient_id uuid := gen_random_uuid();
  firm_id_test uuid := gen_random_uuid();
  contact_id_test uuid := gen_random_uuid();
  lead_id uuid := gen_random_uuid();
  predecessor uuid := gen_random_uuid();
  predecessor_two uuid := gen_random_uuid();
  successor uuid := gen_random_uuid();
  other_next uuid := gen_random_uuid();
  deadline uuid := gen_random_uuid();
  assigned_predecessor uuid := gen_random_uuid();
  dependency_two uuid;
  task public.crm_tasks;
begin
  insert into auth.users(id, email) values
    (owner_id, owner_id::text || '@test.invalid'),
    (recipient_id, recipient_id::text || '@test.invalid');
  insert into public.crm_firms(id, name) values (firm_id_test, 'Regression fixtures');
  insert into public.crm_firm_members(firm_id, user_id, role, status) values
    (firm_id_test, owner_id, 'owner', 'active'),
    (firm_id_test, recipient_id, 'paralegal', 'active');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.crm_contacts(id, firm_id, nature, relationship, display_name)
    values (contact_id_test, firm_id_test, 'person', 'lead', 'Fixture');
  insert into public.crm_opportunities(id, firm_id, contact_id, title, assigned_to)
    values (lead_id, firm_id_test, contact_id_test, 'Fixture', recipient_id);

  insert into public.crm_tasks(id, firm_id, opportunity_id, title, status, assigned_to, is_next_action) values
    (predecessor, firm_id_test, lead_id, 'Predecessor', 'pending', owner_id, false),
    (predecessor_two, firm_id_test, lead_id, 'Second predecessor', 'pending', owner_id, false),
    (successor, firm_id_test, lead_id, 'Successor', 'in_progress', recipient_id, true),
    (other_next, firm_id_test, lead_id, 'Other action', 'pending', owner_id, false);
  perform public.crm_create_task_dependency(predecessor, successor);
  select * into task from public.crm_tasks where id = successor;
  if task.status <> 'waiting' or task.is_next_action or not task.waiting_for_dependencies
    or task.waiting_until is not null then
    raise exception 'New incomplete dependency must put successor on an automatic hold';
  end if;

  perform public.crm_set_next_action(other_next, 1, true);
  begin
    perform public.crm_set_next_action(successor, task.version, true);
    raise exception 'Blocked action unexpectedly marked';
  exception when raise_exception then
    if sqlerrm <> 'Una tarea bloqueada no puede ser la siguiente acción' then raise; end if;
  end;
  if not (select is_next_action from public.crm_tasks where id = other_next) then
    raise exception 'Invalid next action attempt changed the previous mark';
  end if;

  select id into dependency_two from public.crm_create_task_dependency(predecessor_two, successor);
  perform public.crm_complete_task(predecessor, 1, 'Done');
  if (select status from public.crm_tasks where id = successor) <> 'waiting' then
    raise exception 'Successor left waiting before all dependencies were resolved';
  end if;
  perform public.crm_remove_task_dependency(dependency_two);
  select * into task from public.crm_tasks where id = successor;
  if task.status <> 'pending' or task.is_next_action or task.waiting_for_dependencies then
    raise exception 'Unblocked task must return to pending without becoming next action';
  end if;

  task := public.crm_put_task_on_hold(successor, task.version, 'Waiting on client', now() + interval '2 days');
  if task.waiting_started_at is null then raise exception 'Manual wait requires a start time'; end if;
  perform public.crm_create_task_dependency(predecessor_two, successor);
  perform public.crm_complete_task(predecessor_two, 1, 'Done');
  select * into task from public.crm_tasks where id = successor;
  if task.status <> 'waiting' or task.waiting_reason <> 'Waiting on client' or task.waiting_for_dependencies then
    raise exception 'Completing a dependency must not erase a deliberate dated hold';
  end if;

  perform set_config('request.jwt.claim.sub', recipient_id::text, true);
  begin
    perform public.crm_set_task_status(successor, task.version, 'cancelled', null, 'Cancel');
    raise exception 'Recipient unexpectedly cancelled a task created by someone else';
  exception when raise_exception then
    if sqlerrm not like 'Solo quien creó la tarea%' then raise; end if;
  end;
  task := public.crm_reject_task(successor, task.version, 'Return to sender');
  if task.assigned_to is distinct from owner_id then raise exception 'Task did not return to its creator'; end if;

  insert into public.crm_tasks(
    id, firm_id, opportunity_id, title, kind, due_at, deadline_class, validation_status, assigned_to
  ) values (deadline, firm_id_test, lead_id, 'Deadline', 'deadline', now(),
    'judicial', 'proposed', recipient_id);
  insert into public.crm_tasks(id, firm_id, opportunity_id, title, assigned_to)
    values (assigned_predecessor, firm_id_test, lead_id, 'Personal task', recipient_id);
  begin
    perform public.crm_create_task_dependency(assigned_predecessor, other_next);
    raise exception 'Unexpected permission to change another task';
  exception when raise_exception then
    if sqlerrm <> 'No tienes permiso para cambiar las dependencias de ambas tareas' then raise; end if;
  end;
  task := public.crm_complete_task(deadline, 1, 'Recorded');
  if task.status <> 'completed' or task.validation_status <> 'proposed' then
    raise exception 'Completing a deadline must not resolve its proposal';
  end if;
  begin
    perform public.crm_set_task_status(deadline, task.version, 'cancelled', null, 'Cancel');
    raise exception 'Unvalidated completed deadline unexpectedly cancelled';
  exception when raise_exception then
    if sqlerrm not like 'Valida o corrige el plazo pendiente%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  task := public.crm_validate_deadline(deadline, task.version, 'validated', now(), 'Source', null);
  if task.status <> 'completed' or task.validation_status <> 'validated' then
    raise exception 'Authorized actor must be able to validate after completion';
  end if;
end;
$$;

rollback;
