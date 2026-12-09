-- A personal capture can be resolved without becoming a task: done or
-- discarded. Routing stays the third outcome (resolved_kind 'routed', set by
-- crm_route_personal_capture). Resolving an already resolved capture is a
-- no-op, so a retried tap cannot change history.
create function public.crm_resolve_personal_capture(
  target_capture_id uuid,
  resolution text
)
returns public.crm_task_inbox_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  capture public.crm_task_inbox_items;
begin
  if actor is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  if resolution is null or resolution not in ('completed', 'discarded') then
    raise exception 'Indica si la captura está hecha o se descarta.' using errcode = '22023';
  end if;
  select * into capture from public.crm_task_inbox_items
  where id = target_capture_id and user_id = actor and task_id is null
    and public.crm_is_firm_member(firm_id)
  for update;
  if not found then raise exception 'No se encontró la captura personal.' using errcode = 'P0002'; end if;
  if capture.resolved_at is not null then return capture; end if;
  update public.crm_task_inbox_items
  set resolved_at = now(), resolved_kind = resolution
  where id = capture.id
  returning * into capture;
  return capture;
end;
$$;

revoke all on function public.crm_resolve_personal_capture(uuid, text) from public, anon, authenticated;
grant execute on function public.crm_resolve_personal_capture(uuid, text) to authenticated;

notify pgrst, 'reload schema';
