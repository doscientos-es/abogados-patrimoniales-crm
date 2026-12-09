-- Autotareas: a task may have neither a case nor a lead. It is personal:
-- only its creator and its assignee can see it (RLS below), and it is born
-- from the Inbox (a capture) or from the create dialog with no linked record.
-- The context is still unique: never a case and a lead at the same time.

alter table public.crm_tasks
  drop constraint crm_tasks_context_check,
  add constraint crm_tasks_context_check check (
    not (case_id is not null and opportunity_id is not null)
  );

-- A personal task (no case, no lead) is only visible to its creator and its
-- assignee. Linked tasks keep the firm-wide visibility they already had.
-- created_by is always set by the crm_tasks_audit trigger (auth.uid()).
drop policy if exists crm_tasks_select on public.crm_tasks;
create policy crm_tasks_select on public.crm_tasks for select to authenticated using (
  public.crm_is_firm_member(firm_id)
  and (
    case_id is not null
    or opportunity_id is not null
    or assigned_to = auth.uid()
    or created_by = auth.uid()
  )
);

-- Records how a capture left the Inbox. Routing sets 'routed'; the resolve RPC
-- sets 'completed' or 'discarded'.
alter table public.crm_task_inbox_items
  add column resolved_kind text check (resolved_kind in ('completed', 'discarded', 'routed'));

update public.crm_task_inbox_items set resolved_kind = 'routed'
where resolved_at is not null and resolved_task_id is not null;

-- Same contract as 20260924211140, except the context rule: a task needs at
-- most one context, not at least one. A personal task without an assignee
-- belongs to its creator.
drop function if exists public.crm_create_task(
  uuid, uuid, uuid, text, text, text, public.crm_priority,
  timestamptz, timestamptz, uuid, text, text, uuid, jsonb, uuid, boolean
);

create function public.crm_create_task(
  target_firm_id uuid,
  target_case_id uuid,
  target_opportunity_id uuid,
  new_kind text,
  new_title text,
  new_description text,
  new_priority public.crm_priority,
  new_due_at timestamptz,
  new_reminder_at timestamptz,
  new_assigned_to uuid,
  new_deadline_class text default null,
  initial_message text default null,
  new_parent_task_id uuid default null,
  new_meeting_details jsonb default '{}'::jsonb,
  new_workstream_id uuid default null,
  new_critical boolean default false
)
returns public.crm_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  created_task public.crm_tasks;
  current_workstream public.crm_case_workstreams;
begin
  if auth.uid() is null or not public.crm_is_firm_member(target_firm_id) then
    raise exception 'Forbidden';
  end if;
  if nullif(trim(new_title), '') is null then raise exception 'Title is required'; end if;
  if target_case_id is not null and target_opportunity_id is not null then
    raise exception 'Indica un único contexto para la tarea';
  end if;
  if new_kind not in ('task', 'reminder', 'event', 'deadline') then
    raise exception 'Invalid task kind';
  end if;
  if new_kind = 'deadline' and (new_due_at is null or new_deadline_class not in ('judicial', 'extrajudicial')) then
    raise exception 'Deadlines require a due date and class';
  end if;
  if jsonb_typeof(coalesce(new_meeting_details, '{}'::jsonb)) <> 'object' then raise exception 'Meeting details must be an object'; end if;
  if new_workstream_id is not null then
    if target_case_id is null or target_opportunity_id is not null then
      raise exception 'A workstream task must belong to a case';
    end if;
    select * into current_workstream
    from public.crm_case_workstreams
    where id = new_workstream_id
      and firm_id = target_firm_id
      and case_id = target_case_id
    for share;
    if not found then raise exception 'Workstream must belong to the task case and firm'; end if;
  end if;
  if target_case_id is null and target_opportunity_id is null and new_assigned_to is null then
    new_assigned_to := auth.uid();
  end if;

  insert into public.crm_tasks (
    firm_id, case_id, opportunity_id, workstream_id, kind, title, description,
    priority, due_at, due_on, reminder_at, assigned_to, deadline_class,
    validation_status, critical, parent_task_id, meeting_details
  ) values (
    target_firm_id, target_case_id, target_opportunity_id, new_workstream_id,
    new_kind, trim(new_title), coalesce(new_description, ''),
    coalesce(new_priority, 'medium'), new_due_at,
    new_due_at at time zone 'Europe/Madrid', new_reminder_at, new_assigned_to,
    new_deadline_class,
    case when new_kind = 'deadline' then 'proposed' else 'not_required' end,
    coalesce(new_critical, false), new_parent_task_id,
    coalesce(new_meeting_details, '{}'::jsonb)
  ) returning * into created_task;

  if nullif(trim(initial_message), '') is not null then
    insert into public.crm_task_messages(firm_id, task_id, author_id, body, message_type)
    values (created_task.firm_id, created_task.id, auth.uid(), trim(initial_message), 'initial_assignment');
  end if;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (created_task.firm_id, created_task.id, 'created', jsonb_build_object('status', created_task.status));
  return created_task;
end;
$$;

revoke all on function public.crm_create_task(
  uuid, uuid, uuid, text, text, text, public.crm_priority,
  timestamptz, timestamptz, uuid, text, text, uuid, jsonb, uuid, boolean
) from public, anon;
grant execute on function public.crm_create_task(
  uuid, uuid, uuid, text, text, text, public.crm_priority,
  timestamptz, timestamptz, uuid, text, text, uuid, jsonb, uuid, boolean
) to authenticated;

-- A capture can now be routed to a case, to a lead, or to nobody (personal
-- task). The destination is still unique, and a retry recovers the committed
-- task only when the destination, assignee and due date match.
drop function if exists public.crm_route_personal_capture(uuid, uuid, uuid, date);

create function public.crm_route_personal_capture(
  target_capture_id uuid,
  target_case_id uuid,
  target_assignee_id uuid,
  target_due_on date,
  target_opportunity_id uuid default null
)
returns public.crm_tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  capture public.crm_task_inbox_items;
  routed public.crm_tasks;
  title text;
begin
  if actor is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;

  select * into capture from public.crm_task_inbox_items
  where id = target_capture_id and user_id = actor and task_id is null
    and public.crm_is_firm_member(firm_id)
  for update;
  if not found then raise exception 'No se encontró la captura personal.' using errcode = 'P0002'; end if;

  if target_case_id is not null and target_opportunity_id is not null then
    raise exception 'Indica un único destino para la captura.' using errcode = '22023';
  end if;

  -- A retry after a network interruption can recover its own committed task,
  -- but it cannot silently route the same capture to a different destination.
  if capture.resolved_at is not null then
    select * into routed from public.crm_tasks
    where id = capture.resolved_task_id and firm_id = capture.firm_id;
    if found and routed.case_id is not distinct from target_case_id
      and routed.opportunity_id is not distinct from target_opportunity_id
      and routed.assigned_to = target_assignee_id and routed.due_on = target_due_on then
      return routed;
    end if;
    raise exception 'Esta captura ya salió del Inbox.' using errcode = '22023';
  end if;

  if target_due_on is null then raise exception 'Indica la fecha de la tarea.' using errcode = '22023'; end if;
  if target_case_id is not null and not exists (
    select 1 from public.crm_cases
    where id = target_case_id and firm_id = capture.firm_id
  ) then raise exception 'Selecciona un expediente de este despacho.' using errcode = '22023'; end if;
  if target_opportunity_id is not null and not exists (
    select 1 from public.crm_opportunities
    where id = target_opportunity_id and firm_id = capture.firm_id
  ) then raise exception 'Selecciona un lead de este despacho.' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.crm_firm_members
    where firm_id = capture.firm_id and user_id = target_assignee_id and status = 'active'
  ) then raise exception 'Selecciona una persona activa del despacho.' using errcode = '22023'; end if;

  title := btrim(capture.capture_text);
  routed := public.crm_create_task(
    capture.firm_id, target_case_id, target_opportunity_id, 'task', left(title, 240),
    concat_ws(E'\n\n', case when char_length(title) > 240 then title end, nullif(btrim(capture.capture_notes), '')),
    'medium', (target_due_on + time '23:59') at time zone 'Europe/Madrid', null,
    target_assignee_id
  );

  update public.crm_task_inbox_items
  set resolved_at = now(), resolved_task_id = routed.id, resolved_kind = 'routed'
  where id = capture.id;

  return routed;
end;
$$;

revoke all on function public.crm_route_personal_capture(uuid, uuid, uuid, date, uuid) from public, anon, authenticated;
grant execute on function public.crm_route_personal_capture(uuid, uuid, uuid, date, uuid) to authenticated;

notify pgrst, 'reload schema';
