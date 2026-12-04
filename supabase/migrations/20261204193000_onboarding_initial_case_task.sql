-- A case opened from onboarding gets its first operational next action in the
-- same transaction. The existing onboarding lock and linked-case guard make
-- retries safe; direct case creation and existing matters are unaffected.
do $$
declare
  definition text;
  anchor constant text := $anchor$  update public.crm_onboardings
  set case_id = saved_case.id, next_action = 'Expediente abierto'$anchor$;
  replacement constant text := $patch$  -- case_id links to the existing task and case routes. Do not copy
  -- opportunity_id: the Lead owns a separate next-action slot.
  insert into public.crm_tasks (
    firm_id, case_id, kind, title, description, priority, assigned_to, is_next_action
  ) values (
    saved_case.firm_id, saved_case.id, 'task', 'Revisar arranque',
    'Revisa el expediente y concreta la primera actuación.',
    saved_case.priority, coalesce(saved_case.assigned_to, auth.uid()), true
  );

  update public.crm_onboardings
  set case_id = saved_case.id, next_action = 'Expediente abierto'$patch$;
begin
  select pg_get_functiondef(
    'public.crm_open_onboarding_case(uuid,integer,text,text,text,text,public.crm_priority,uuid,text,text)'::regprocedure
  ) into definition;
  if position(anchor in definition) = 0
    or position('Registra la entrega del manual antes de abrir el expediente' in definition) = 0
  then
    raise exception 'Apply onboarding handoff and manual delivery before the initial case task';
  end if;
  execute replace(definition, anchor, replacement);
end $$;

notify pgrst, 'reload schema';
