-- A dependency wait does not have a manual review date. Keep the two reasons
-- separate so completing a predecessor cannot silently undo a deliberate hold.
alter table public.crm_tasks
  add column waiting_for_dependencies boolean not null default false,
  add column waiting_started_at timestamptz,
  drop constraint crm_tasks_waiting_details_check,
  add constraint crm_tasks_waiting_details_check check (
    (not waiting_for_dependencies or status = 'waiting')
    and (status <> 'waiting' or waiting_for_dependencies or
      (nullif(trim(waiting_reason), '') is not null and waiting_until is not null))
  );

-- Recover the start only from a real waiting event, not from an unrelated edit.
update public.crm_tasks as task
set waiting_started_at = waits.started_at
from (
  select task_id, max(created_at) as started_at
  from public.crm_task_events
  where event_type = 'waiting_started'
  group by task_id
) as waits
where task.id = waits.task_id and task.status = 'waiting'
  -- Leave historic assignments to inactive members for explicit reassignment.
  and (
    task.assigned_to is null or exists (
      select 1 from public.crm_firm_members as member
      where member.firm_id = task.firm_id and member.user_id = task.assigned_to
        and member.status = 'active'
    )
  );

create function public.crm_stamp_task_waiting_since()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'waiting' then
    new.waiting_for_dependencies := false;
    new.waiting_started_at := null;
  elsif new.waiting_for_dependencies then
    new.waiting_started_at := null;
  elsif tg_op = 'INSERT' then
    new.waiting_started_at := now();
  elsif old.status <> 'waiting' or old.waiting_for_dependencies then
    new.waiting_started_at := now();
  else
    new.waiting_started_at := coalesce(old.waiting_started_at, now());
  end if;
  return new;
end;
$$;

create trigger crm_tasks_stamp_waiting_since
before insert or update of status, waiting_for_dependencies on public.crm_tasks
for each row execute function public.crm_stamp_task_waiting_since();

create or replace function public.crm_validate_task_execution()
returns trigger language plpgsql set search_path = public as $$
begin
  perform public.crm_assert_active_task_assignee(new.firm_id, new.assigned_to);
  if public.crm_task_is_blocked(new.id) then
    if new.status = 'pending' or new.status = 'in_progress' or new.status = 'completed' then
      raise exception 'La tarea está bloqueada por una dependencia pendiente';
    end if;
    if new.is_next_action then
      raise exception 'Una tarea bloqueada no puede ser la siguiente acción';
    end if;
  end if;
  return new;
end;
$$;

drop trigger crm_tasks_validate_execution on public.crm_tasks;
create trigger crm_tasks_validate_execution
before insert or update of status, assigned_to, is_next_action on public.crm_tasks
for each row execute function public.crm_validate_task_execution();

create function public.crm_sync_task_dependency_wait(target_task_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare target public.crm_tasks;
begin
  select * into target from public.crm_tasks where id = target_task_id for update;
  if not found or target.status in ('completed', 'cancelled') then return; end if;
  -- A legacy inactive assignee must not block updates to tasks elsewhere in the chain.
  if target.assigned_to is not null and not exists (
    select 1 from public.crm_firm_members as member
    where member.firm_id = target.firm_id and member.user_id = target.assigned_to
      and member.status = 'active'
  ) then return; end if;
  if public.crm_task_is_blocked(target.id) then
    if target.status <> 'waiting' then
      update public.crm_tasks set
        status = 'waiting', waiting_for_dependencies = true, is_next_action = false
      where id = target.id;
    elsif target.is_next_action then
      update public.crm_tasks set is_next_action = false where id = target.id;
    end if;
  elsif target.waiting_for_dependencies then
    update public.crm_tasks set status = 'pending', waiting_for_dependencies = false
    where id = target.id;
  end if;
end;
$$;

create function public.crm_sync_task_dependency_edge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform public.crm_sync_task_dependency_wait(old.successor_task_id);
  else
    perform public.crm_sync_task_dependency_wait(new.successor_task_id);
  end if;
  return null;
end;
$$;

create trigger crm_task_dependencies_sync_wait
after insert or delete on public.crm_task_dependencies
for each row execute function public.crm_sync_task_dependency_edge();

create function public.crm_sync_task_successor_waits()
returns trigger language plpgsql security definer set search_path = '' as $$
declare successor_id uuid;
begin
  -- Same ordering for concurrent updates; the chain's existing notification
  -- trigger also keeps control of the relative due date and unblocking notice.
  for successor_id in
    select successor_task_id from public.crm_task_dependencies
    where predecessor_task_id = new.id
    order by successor_task_id
  loop
    perform public.crm_sync_task_dependency_wait(successor_id);
  end loop;
  return null;
end;
$$;

create trigger crm_tasks_sync_successor_waits
after update of status on public.crm_tasks
for each row when ((old.status = 'completed') is distinct from (new.status = 'completed'))
execute function public.crm_sync_task_successor_waits();

revoke all on function public.crm_sync_task_dependency_wait(uuid),
  public.crm_sync_task_dependency_edge(), public.crm_sync_task_successor_waits()
  from public, anon, authenticated;

-- Repair inconsistent open tasks only; leave unaffected line marks and all
-- completed/cancelled history alone.
do $$
declare successor_id uuid;
begin
  for successor_id in
    select distinct dependency.successor_task_id
    from public.crm_task_dependencies as dependency
    join public.crm_tasks as task on task.id = dependency.successor_task_id
    where task.status not in ('completed', 'cancelled')
      and public.crm_task_is_blocked(task.id)
  loop
    perform public.crm_sync_task_dependency_wait(successor_id);
  end loop;
end;
$$;

create or replace function public.crm_set_next_action(
  target_task_id uuid,
  target_expected_version integer,
  enabled boolean
)
returns public.crm_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  current_task public.crm_tasks;
  saved_task public.crm_tasks;
begin
  select * into current_task
  from public.crm_tasks
  where id = target_task_id
  for update;
  if not found then raise exception 'Task not found'; end if;

  perform public.crm_assert_task_member(current_task);
  if not public.crm_task_actor_can_manage(current_task) then
    raise exception 'Only the requester or an administrator can choose the next action';
  end if;
  if current_task.version <> target_expected_version then
    raise exception 'Task changed by another user; reload before saving' using errcode = '40001';
  end if;
  if enabled and current_task.status in ('completed', 'cancelled') then
    raise exception 'Only open tasks can be the next action';
  end if;

  if enabled and public.crm_task_is_blocked(current_task.id) then
    raise exception 'Una tarea bloqueada no puede ser la siguiente acción';
  end if;

  if enabled then
    update public.crm_tasks
    set is_next_action = false
    where firm_id = current_task.firm_id
      and id <> current_task.id
      and is_next_action
      and status in ('pending', 'in_progress', 'waiting')
      and (
        (current_task.workstream_id is not null and workstream_id = current_task.workstream_id)
        or (
          current_task.workstream_id is null
          and current_task.case_id is not null
          and case_id = current_task.case_id
          and workstream_id is null
        )
        or (
          current_task.opportunity_id is not null
          and opportunity_id = current_task.opportunity_id
        )
      );
  end if;

  update public.crm_tasks
  set is_next_action = enabled
  where id = current_task.id
  returning * into saved_task;

  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (
    saved_task.firm_id,
    saved_task.id,
    'next_action_changed',
    jsonb_build_object('enabled', enabled)
  );
  return saved_task;
end;
$$;

create or replace function public.crm_reactivate_waiting_tasks()
returns integer language plpgsql security definer set search_path = public as $$
declare task_record public.crm_tasks; reactivated_count integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  for task_record in
    select * from public.crm_tasks
    where status = 'waiting'
      and waiting_until <= now()
      and public.crm_is_firm_member(firm_id)
      and not public.crm_task_is_blocked(id)
    for update
  loop
    update public.crm_tasks set status = 'pending' where id = task_record.id;
    insert into public.crm_task_events(firm_id, task_id, event_type, payload)
    values (task_record.firm_id, task_record.id, 'waiting_review_due', '{}'::jsonb);
    reactivated_count := reactivated_count + 1;
  end loop;
  return reactivated_count;
end;
$$;

create or replace function public.crm_set_task_status(
  target_task_id uuid, target_expected_version integer, new_status public.crm_task_status,
  result_text text default null, cancellation_text text default null
)
returns public.crm_tasks language plpgsql security definer set search_path = public as $$
declare current_task public.crm_tasks; saved_task public.crm_tasks; old_status public.crm_task_status;
begin
  select * into current_task from public.crm_tasks where id = target_task_id for update;
  if not found then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(current_task);
  if new_status <> 'cancelled' and current_task.assigned_to is distinct from auth.uid()
    and not public.crm_task_actor_can_manage(current_task) then
    raise exception 'Only the responsible user or requester can change this status';
  end if;
  if current_task.version <> target_expected_version then raise exception 'Task changed by another user; reload before saving' using errcode = '40001'; end if;
  if new_status = 'waiting' then raise exception 'Use crm_put_task_on_hold'; end if;
  if new_status = 'completed' then raise exception 'Use crm_complete_task'; end if;
  if current_task.status = 'completed' and current_task.kind = 'deadline'
    and current_task.validation_status = 'proposed' then
    raise exception 'Valida o corrige el plazo pendiente antes de cambiar el estado';
  end if;
  if new_status = 'cancelled' and not coalesce(
    case
      when current_task.created_by is not null then current_task.created_by = auth.uid()
      when current_task.case_id is not null then exists (
        select 1 from public.crm_cases
        where id = current_task.case_id and firm_id = current_task.firm_id and assigned_to = auth.uid()
      )
      when current_task.opportunity_id is not null then exists (
        select 1 from public.crm_opportunities
        where id = current_task.opportunity_id and firm_id = current_task.firm_id and assigned_to = auth.uid()
      )
      else false
    end, false
  ) then raise exception 'Solo quien creó la tarea o el responsable de la ficha en tareas automáticas puede cancelarla'; end if;
  if new_status = 'cancelled' and nullif(trim(cancellation_text), '') is null then raise exception 'Cancellation reason is required'; end if;
  old_status := current_task.status;
  update public.crm_tasks set status = new_status,
    cancellation_reason = case when new_status = 'cancelled' then trim(cancellation_text) else '' end
  where id = current_task.id returning * into saved_task;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (saved_task.firm_id, saved_task.id, 'status_changed', jsonb_build_object('from', old_status, 'to', new_status));
  return saved_task;
end;
$$;

create or replace function public.crm_reject_task(
  target_task_id uuid, target_expected_version integer, reason text
)
returns public.crm_tasks language plpgsql security definer set search_path = public as $$
declare current_task public.crm_tasks; saved_task public.crm_tasks;
begin
  select * into current_task from public.crm_tasks where id = target_task_id for update;
  if not found then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(current_task);
  if current_task.assigned_to is distinct from auth.uid() or current_task.created_by is null
    or current_task.created_by = auth.uid() or current_task.status in ('completed', 'cancelled') then
    raise exception 'Solo quien recibió la tarea puede devolverla a quien la creó';
  end if;
  perform public.crm_assert_active_task_assignee(current_task.firm_id, current_task.created_by);
  if current_task.version <> target_expected_version then raise exception 'Task changed by another user; reload before saving' using errcode = '40001'; end if;
  if nullif(trim(reason), '') is null then raise exception 'Rejection reason is required'; end if;
  update public.crm_tasks set rejection_reason = trim(reason), rejected_at = now(),
    assigned_to = current_task.created_by, opened_at = null, opened_by = null
  where id = current_task.id returning * into saved_task;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (saved_task.firm_id, saved_task.id, 'rejected', jsonb_build_object('reason', trim(reason)));
  return saved_task;
end;
$$;

create or replace function public.crm_validate_deadline(
  target_task_id uuid, target_expected_version integer, decision text,
  confirmed_due_at timestamptz, source_reference text, professional_note text
)
returns public.crm_tasks language plpgsql security definer set search_path = public as $$
declare current_task public.crm_tasks; updated_task public.crm_tasks; actor_role public.crm_member_role;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if decision is null or decision not in ('validated', 'rejected') then raise exception 'Invalid validation decision'; end if;
  select * into current_task from public.crm_tasks where id = target_task_id for update;
  if not found or current_task.kind <> 'deadline' then raise exception 'Deadline not found'; end if;
  if not public.crm_is_firm_member(current_task.firm_id) then raise exception 'Forbidden'; end if;
  select role into actor_role from public.crm_firm_members
  where firm_id = current_task.firm_id and user_id = auth.uid() and status = 'active';
  if actor_role is null or actor_role not in ('owner', 'admin', 'lawyer') then
    raise exception 'Only an owner, administrator or lawyer can validate or reject a legal deadline';
  end if;
  if current_task.version <> target_expected_version then
    raise exception 'Deadline changed by another user; reload before validating' using errcode = '40001';
  end if;
  if decision = 'validated' and (confirmed_due_at is null or nullif(trim(source_reference), '') is null) then
    raise exception 'Validated deadlines require a due date and source';
  end if;
  update public.crm_tasks set validation_status = decision,
    due_at = coalesce(confirmed_due_at, due_at), due_on = coalesce(confirmed_due_at, due_at) at time zone 'Europe/Madrid',
    deadline_source = trim(coalesce(source_reference, '')), validation_note = trim(coalesce(professional_note, '')),
    validated_by = case when decision = 'validated' then auth.uid() else null end,
    validated_at = case when decision = 'validated' then now() else null end
  where id = target_task_id returning * into updated_task;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (updated_task.firm_id, updated_task.id, 'deadline_' || decision,
    jsonb_build_object('version', updated_task.version, 'has_source', nullif(updated_task.deadline_source, '') is not null));
  return updated_task;
end;
$$;

create or replace function public.crm_add_next_task(
  target_task_id uuid,
  new_title text,
  new_description text default '',
  new_priority public.crm_priority default 'medium',
  new_assigned_to uuid default null,
  new_due_at timestamptz default null,
  new_due_days integer default null,
  new_due_time text default null,
  initial_message text default null
)
returns public.crm_tasks language plpgsql security definer set search_path = public as $$
declare
  base_task public.crm_tasks;
  tail_task_id uuid;
  tail_completed boolean;
  created_task public.crm_tasks;
begin
  select * into base_task from public.crm_tasks where id = target_task_id;
  if not found then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(base_task);
  if not public.crm_task_actor_can_manage(base_task) then raise exception 'Forbidden'; end if;
  if new_due_days is not null and (new_due_days < 1 or new_due_days > 365) then
    raise exception 'Days after the previous phase must be between 1 and 365';
  end if;
  if new_due_time is not null and new_due_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Invalid due time';
  end if;

  with recursive chain(id, depth, created_at) as (
    select base_task.id, 0, base_task.created_at
    union
    select successor.id, chain.depth + 1, successor.created_at
    from chain
    join public.crm_task_dependencies dependency on dependency.predecessor_task_id = chain.id
    join public.crm_tasks successor on successor.id = dependency.successor_task_id
    where successor.status <> 'cancelled' and chain.depth < 100
  )
  select id into tail_task_id from chain order by depth desc, created_at desc limit 1;
  select status = 'completed' into tail_completed from public.crm_tasks where id = tail_task_id;
  if tail_completed and new_due_days is not null then
    new_due_at := (((now() at time zone 'Europe/Madrid')::date + new_due_days)
      + coalesce(new_due_time, '18:00')::time) at time zone 'Europe/Madrid';
    new_due_days := null;
  end if;

  created_task := public.crm_create_task(
    target_firm_id => base_task.firm_id,
    target_case_id => base_task.case_id,
    target_opportunity_id => base_task.opportunity_id,
    new_kind => 'task',
    new_title => new_title,
    new_description => new_description,
    new_priority => new_priority,
    new_due_at => case when new_due_days is null then new_due_at end,
    new_reminder_at => null,
    new_assigned_to => new_assigned_to,
    initial_message => initial_message,
    new_workstream_id => base_task.workstream_id
  );

  if new_due_days is not null then
    update public.crm_tasks
    set details = details || jsonb_build_object(
      'chain', jsonb_build_object('due_days', new_due_days, 'due_time', coalesce(new_due_time, '18:00'))
    )
    where id = created_task.id
    returning * into created_task;
  end if;

  perform public.crm_create_task_dependency(tail_task_id, created_task.id);
  select * into created_task from public.crm_tasks where id = created_task.id;
  return created_task;
end;
$$;

create or replace function public.crm_create_task_dependency(target_predecessor_id uuid, target_successor_id uuid)
returns public.crm_task_dependencies language plpgsql security definer set search_path = public as $$
declare predecessor public.crm_tasks; successor public.crm_tasks; created_dependency public.crm_task_dependencies;
begin
  perform 1 from public.crm_tasks
  where id in (target_predecessor_id, target_successor_id)
  order by id for update;
  select * into predecessor from public.crm_tasks where id = target_predecessor_id;
  select * into successor from public.crm_tasks where id = target_successor_id;
  if not found or predecessor.id is null or successor.id is null then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(predecessor);
  if predecessor.firm_id <> successor.firm_id then raise exception 'Tasks must belong to the same firm'; end if;
  if not coalesce(public.crm_task_actor_can_manage(predecessor), false)
    or not coalesce(public.crm_task_actor_can_manage(successor), false) then
    raise exception 'No tienes permiso para cambiar las dependencias de ambas tareas';
  end if;
  if exists (
    with recursive chain(id) as (
      select successor.id union select dependency.successor_task_id
      from public.crm_task_dependencies dependency join chain on dependency.predecessor_task_id = chain.id
    ) select 1 from chain where id = predecessor.id
  ) then raise exception 'Task dependencies cannot contain cycles'; end if;
  insert into public.crm_task_dependencies(firm_id, predecessor_task_id, successor_task_id, created_by)
  values (predecessor.firm_id, predecessor.id, successor.id, auth.uid()) returning * into created_dependency;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (predecessor.firm_id, successor.id, 'dependency_added', jsonb_build_object('predecessor_task_id', predecessor.id));
  return created_dependency;
end;
$$;

create or replace function public.crm_remove_task_dependency(target_dependency_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare current_dependency public.crm_task_dependencies; predecessor public.crm_tasks; successor public.crm_tasks;
begin
  select * into current_dependency from public.crm_task_dependencies where id = target_dependency_id for update;
  if not found then raise exception 'Dependency not found'; end if;
  select * into predecessor from public.crm_tasks where id = current_dependency.predecessor_task_id;
  perform public.crm_assert_task_member(predecessor);
  select * into successor from public.crm_tasks where id = current_dependency.successor_task_id;
  if not coalesce(public.crm_task_actor_can_manage(predecessor), false)
    or not coalesce(public.crm_task_actor_can_manage(successor), false) then
    raise exception 'No tienes permiso para cambiar las dependencias de ambas tareas';
  end if;
  delete from public.crm_task_dependencies where id = current_dependency.id;
end;
$$;

notify pgrst, 'reload schema';
