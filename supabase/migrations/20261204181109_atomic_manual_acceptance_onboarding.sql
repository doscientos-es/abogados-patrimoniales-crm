-- Keep acceptance, the onboarding record and its proforma task in one transaction.
-- Online acceptance already creates its onboarding via a different function.
do $$
declare
  definition text;
  anchor text := $anchor$  if transition_stage = 'won' then
    perform public.crm_create_task($anchor$;
  replacement text := $patch$  if transition_stage = 'won' then
    if nullif(trim(new_details #>> '{aceptacion,fecha}'), '') is null
      or nullif(next_quote ->> 'versionEnviada', '') is null
      or new_details #>> '{aceptacion,version}' is distinct from next_quote ->> 'versionEnviada'
      or next_engagement ->> 'decision' is distinct from 'Aceptado verbalmente' then
      raise exception 'A Lead can be accepted only after the sent quote version and client acceptance are recorded';
    end if;
    if not exists (
      select 1 from public.crm_onboardings
        where firm_id = saved_opportunity.firm_id and opportunity_id = saved_opportunity.id
    ) then
      perform public.crm_create_onboarding(
        saved_opportunity.firm_id, saved_opportunity.contact_id, saved_opportunity.id,
        saved_opportunity.title,
        coalesce(nullif(trim(next_quote ->> 'referencia'), ''), saved_opportunity.reference),
        case when coalesce(next_quote ->> 'importeEnviado', '') ~ '^[0-9]{1,10}([.][0-9]{1,2})?$'
          then (next_quote ->> 'importeEnviado')::numeric else null end,
        saved_opportunity.assigned_to, null, 'Preparar y enviar proforma'
      );
    end if;
    perform public.crm_create_task($patch$;
begin
  select pg_get_functiondef(
    'public.crm_save_opportunity_details(uuid,integer,jsonb,public.crm_opportunity_stage,text,text)'::regprocedure
  ) into definition;
  if position(replacement in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected lead acceptance implementation; onboarding patch not applied';
  end if;
  execute replace(definition, anchor, replacement);
end;
$$;
