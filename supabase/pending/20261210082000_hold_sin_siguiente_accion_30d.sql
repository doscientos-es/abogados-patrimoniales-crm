-- A task on hold stops being the next action, and its review date cannot be
-- more than 30 days out. The server clamps the date (the dialog also caps
-- its date picker, so the user sees the limit before submitting).
create or replace function public.crm_put_task_on_hold(
  target_task_id uuid, target_expected_version integer, reason text, review_at timestamptz,
  detail text default null
)
returns public.crm_tasks language plpgsql security definer set search_path = public as $$
declare current_task public.crm_tasks; saved_task public.crm_tasks; capped_review_at timestamptz;
begin
  select * into current_task from public.crm_tasks where id = target_task_id for update;
  if not found then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(current_task);
  if current_task.assigned_to is distinct from auth.uid() and not public.crm_task_actor_can_manage(current_task) then raise exception 'Forbidden'; end if;
  if current_task.version <> target_expected_version then raise exception 'Task changed by another user; reload before saving' using errcode = '40001'; end if;
  if nullif(trim(reason), '') is null or review_at is null then raise exception 'Waiting tasks require a reason and review date'; end if;
  capped_review_at := least(review_at, now() + interval '30 days');
  update public.crm_tasks set status = 'waiting', waiting_reason = trim(reason), waiting_until = capped_review_at,
    waiting_detail = trim(coalesce(detail, '')), is_next_action = false where id = current_task.id returning * into saved_task;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (saved_task.firm_id, saved_task.id, 'waiting_started', jsonb_build_object('review_at', capped_review_at));
  return saved_task;
end;
$$;

notify pgrst, 'reload schema';
