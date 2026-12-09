-- Publish before the new client. Keep crm_complete_task compatible with already
-- open browser tabs; the new client uses this explicit completion contract.
alter table public.crm_tasks
  drop constraint crm_tasks_completion_result_check,
  add constraint crm_tasks_completion_result_check check (
    status <> 'completed' or relevance = 'normal'
    or nullif(btrim(completion_result, E' \t\r\n'), '') is not null
  );

create function public.crm_complete_task_with_continuation(
  target_task_id uuid,
  target_expected_version integer,
  result_text text,
  continuity_decision text,
  task_relevance text,
  next_title text,
  next_assignee_id uuid,
  next_due_on date
)
returns public.crm_tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_task public.crm_tasks;
  saved_task public.crm_tasks;
  continuation public.crm_tasks;
  source_subtasks jsonb;
  copied_subtasks jsonb := '[]'::jsonb;
  clean_result text := btrim(coalesce(result_text, ''), E' \t\r\n');
  clean_title text := nullif(btrim(next_title, E' \t\r\n'), '');
  create_continuation boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into current_task from public.crm_tasks where id = target_task_id for update;
  if not found then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(current_task);
  if public.crm_task_actor_can_work(current_task) is not true then
    raise exception 'Forbidden';
  end if;
  if current_task.version is distinct from target_expected_version then
    raise exception 'Task changed by another user; reload before saving' using errcode = '40001';
  end if;
  if current_task.status in ('completed', 'cancelled') then
    raise exception 'La tarea ya está cerrada.';
  end if;
  if task_relevance is null or task_relevance not in ('normal', 'activity', 'milestone') then
    raise exception 'Selecciona la relevancia de la tarea.';
  end if;
  if task_relevance <> 'normal' and clean_result = '' then
    raise exception 'Añade el resultado de la actuación o el hito.';
  end if;
  if current_task.is_next_action then
    if continuity_decision is null or continuity_decision not in (
      'create_next_task', 'create_next_task_with_subtasks', 'close_without_continuity'
    ) then raise exception 'Indica la siguiente acción o cierra sin continuidad.'; end if;
  elsif continuity_decision is not null then
    raise exception 'Solo una siguiente acción puede tener continuidad al completarse.';
  end if;

  create_continuation := coalesce(
    continuity_decision in ('create_next_task', 'create_next_task_with_subtasks'), false
  );
  if create_continuation then
    if clean_title is null or char_length(clean_title) > 240
      or next_assignee_id is null or next_due_on is null or not isfinite(next_due_on) then
      raise exception 'Indica qué se hará, quién lo hará y la fecha.';
    end if;
    perform public.crm_assert_active_task_assignee(current_task.firm_id, next_assignee_id);
  elsif next_title is not null or next_assignee_id is not null or next_due_on is not null then
    raise exception 'El cierre sin continuidad no puede incluir una siguiente acción.';
  end if;

  if continuity_decision = 'create_next_task_with_subtasks' then
    source_subtasks := coalesce(current_task.details -> 'subtasks', '[]'::jsonb);
    if jsonb_typeof(source_subtasks) <> 'array' then
      raise exception 'No se pudieron leer las subtareas.';
    end if;
    select coalesce(jsonb_agg(
      item || jsonb_build_object(
        'id', gen_random_uuid(), 'origin_task_id', current_task.id, 'origin_subtask_id', item ->> 'id'
      ) order by ordinal
    ), '[]'::jsonb)
    into copied_subtasks
    from jsonb_array_elements(source_subtasks) with ordinality as checklist(item, ordinal)
    where item -> 'done' = 'false'::jsonb and coalesce(item ->> 'converted_to', '') = '';
  end if;

  update public.crm_tasks
  set status = 'completed', completed_at = coalesce(completed_at, now()),
    completion_result = clean_result, relevance = task_relevance
  where id = current_task.id returning * into saved_task;

  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (saved_task.firm_id, saved_task.id, 'completed',
    jsonb_build_object('continuity', continuity_decision, 'relevance', saved_task.relevance));

  if create_continuation then
    insert into public.crm_tasks (
      firm_id, case_id, opportunity_id, workstream_id, kind, title, description,
      priority, assigned_to, due_at, due_on, parent_task_id, is_next_action,
      validation_status, details
    ) values (
      current_task.firm_id, current_task.case_id, current_task.opportunity_id,
      current_task.workstream_id, 'task', clean_title, '',
      current_task.priority, next_assignee_id,
      (next_due_on + time '09:00') at time zone 'Europe/Madrid', next_due_on,
      current_task.id, true, 'not_required',
      case when continuity_decision = 'create_next_task_with_subtasks'
        then jsonb_build_object('subtasks', copied_subtasks) else '{}'::jsonb end
    ) returning * into continuation;
    insert into public.crm_task_events(firm_id, task_id, event_type, payload)
    values (continuation.firm_id, continuation.id, 'continuation_created',
      jsonb_build_object('parent_task_id', current_task.id, 'copied_subtasks', jsonb_array_length(copied_subtasks)));
  end if;
  return saved_task;
end;
$$;

revoke all on function public.crm_complete_task_with_continuation(uuid, integer, text, text, text, text, uuid, date)
  from public, anon, authenticated;
grant execute on function public.crm_complete_task_with_continuation(uuid, integer, text, text, text, text, uuid, date)
  to authenticated;

notify pgrst, 'reload schema';
