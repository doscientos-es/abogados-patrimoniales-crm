-- The old crm_complete_task auto-created a "Continuación: X" task whenever a
-- next action was completed. Completion now goes through the explicit
-- contract crm_complete_task_with_continuation, where the next action (if any)
-- is named by the user. The old name stays as a thin delegate for already
-- open browser tabs and the dependency-wait regression test; it can only
-- close a task, never invent a continuation.

drop function if exists public.crm_complete_task(uuid, integer, text, text);
drop function if exists public.crm_complete_task(uuid, integer, text, text, text);

create function public.crm_complete_task(
  target_task_id uuid,
  target_expected_version integer,
  result_text text,
  continuity_decision text default null,
  task_relevance text default 'normal'
)
returns public.crm_tasks
language sql
security definer
set search_path = public
as $$
  select public.crm_complete_task_with_continuation(
    target_task_id, target_expected_version, result_text, continuity_decision,
    coalesce(task_relevance, 'normal'), null, null, null
  );
$$;

revoke all on function public.crm_complete_task(uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.crm_complete_task(uuid, integer, text, text, text) to authenticated;

-- crm_complete_and_unlock keeps its name; it now completes through the same
-- explicit contract instead of the old auto-continuation path. A caller that
-- asks for a continuation without naming it gets an error instead of a
-- silent "Continuación: X".
create or replace function public.crm_complete_and_unlock(
  target_task_id uuid,
  target_expected_version integer,
  result_text text,
  continuity_decision text default null
)
returns public.crm_tasks
language sql
security definer
set search_path = public
as $$
  select public.crm_complete_task_with_continuation(
    target_task_id, target_expected_version, result_text, continuity_decision,
    'normal', null, null, null
  );
$$;

-- Same body as 20261209090434, except the guard now points at the explicit
-- completion RPC.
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
  if new_status = 'completed' then raise exception 'Use crm_complete_task_with_continuation'; end if;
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

notify pgrst, 'reload schema';
