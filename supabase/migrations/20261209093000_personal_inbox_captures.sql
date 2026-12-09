-- Legacy task-linked entries are retained, but the personal Inbox now only lists
-- unresolved, unlinked captures. A self-assigned case task is still a case task.
drop trigger crm_tasks_self_assigned_inbox on public.crm_tasks;

alter table public.crm_task_inbox_items
  drop constraint crm_task_inbox_items_stage_check,
  add constraint crm_task_inbox_items_stage_check check (stage in (
    'inbox', 'clarify', 'delegate', 'next', 'now', 'waiting', 'weekly_review', 'later'
  )),
  add column capture_notes text not null default '',
  add column capture_due_on date,
  add column resolved_at timestamptz,
  add column resolved_task_id uuid references public.crm_tasks(id) on delete set null;

revoke insert, update on public.crm_task_inbox_items from authenticated;
grant insert (firm_id, user_id, task_id, capture_text, position, stage, capture_notes, capture_due_on)
  on public.crm_task_inbox_items to authenticated;
grant update (stage) on public.crm_task_inbox_items to authenticated;

create function public.crm_route_personal_capture(
  target_capture_id uuid,
  target_case_id uuid,
  target_assignee_id uuid,
  target_due_on date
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

  -- A retry after a network interruption can recover its own committed task,
  -- but it cannot silently route the same capture to a different case or assignee.
  if capture.resolved_at is not null then
    select * into routed from public.crm_tasks
    where id = capture.resolved_task_id and firm_id = capture.firm_id;
    if found and routed.case_id = target_case_id
      and routed.assigned_to = target_assignee_id and routed.due_on = target_due_on then
      return routed;
    end if;
    raise exception 'Esta captura ya salió del Inbox.' using errcode = '22023';
  end if;

  if target_due_on is null then raise exception 'Indica la fecha de la tarea.' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.crm_cases
    where id = target_case_id and firm_id = capture.firm_id
  ) then raise exception 'Selecciona un expediente de este despacho.' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.crm_firm_members
    where firm_id = capture.firm_id and user_id = target_assignee_id and status = 'active'
  ) then raise exception 'Selecciona una persona activa del despacho.' using errcode = '22023'; end if;

  title := btrim(capture.capture_text);
  routed := public.crm_create_task(
    capture.firm_id, target_case_id, null, 'task', left(title, 240),
    concat_ws(E'\n\n', case when char_length(title) > 240 then title end, nullif(btrim(capture.capture_notes), '')),
    'medium', (target_due_on + time '23:59') at time zone 'Europe/Madrid', null,
    target_assignee_id
  );

  update public.crm_task_inbox_items set resolved_at = now(), resolved_task_id = routed.id
  where id = capture.id;

  return routed;
end;
$$;

revoke all on function public.crm_route_personal_capture(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.crm_route_personal_capture(uuid, uuid, uuid, date) to authenticated;
notify pgrst, 'reload schema';
