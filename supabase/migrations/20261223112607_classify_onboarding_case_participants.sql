-- Classify known roles only on a newly opened onboarding case. The archived
-- lead snapshot remains intact and existing cases are not changed.
do $$
declare
  definition text;
  root_anchor constant text := $anchor$  insert into public.crm_case_participants (firm_id, case_id, contact_id, name, role, details)
  values (
    saved_case.firm_id, saved_case.id, current_record.contact_id,
    primary_contact_name, primary_role,
    jsonb_build_object('source', 'lead', 'sourceOpportunityId', current_record.opportunity_id)
  );$anchor$;
  root_replacement constant text := $patch$  insert into public.crm_case_participants (
    firm_id, case_id, contact_id, name, role, side, role_key, is_principal, details
  ) values (
    saved_case.firm_id, saved_case.id, current_record.contact_id,
    primary_contact_name, 'Cliente', 'ours', 'cliente', true,
    jsonb_build_object('source', 'lead', 'sourceOpportunityId', current_record.opportunity_id,
      'rolesAdicionales', case
        when lower(trim(coalesce(primary_role, ''))) in ('', 'cliente', 'contacto principal')
          then '[]'::jsonb
        else jsonb_build_array(primary_role)
      end)
  );$patch$;
  loop_anchor constant text := $anchor$      participant_contact_id := null;$anchor$;
  loop_replacement constant text := $patch$      if nullif(participant ->> 'retiradoEn', '') is not null then continue; end if;
      participant_contact_id := null;$patch$;
  completion_anchor constant text := $anchor$  declare
    missing_lead_data jsonb;$anchor$;
  completion_replacement constant text := $patch$  declare
    missing_lead_data jsonb;
    extra_roles jsonb;
    deceased_id uuid;
    death_input text;
    death_date date;
    deceased_count integer;
    missing_deceased_contacts integer;
    death_value_count integer;$patch$;
  fill_anchor constant text := $anchor$    missing_lead_data := public.crm_fill_case_from_accepted_lead(saved_case.id);$anchor$;
  fill_replacement constant text := $patch$    select coalesce(jsonb_agg(distinct role order by role), '[]'::jsonb) into extra_roles
    from public.crm_case_participants
    where firm_id = saved_case.firm_id and case_id = saved_case.id
      and contact_id = current_record.contact_id and not is_principal
      and lower(trim(role)) not in ('cliente', 'contacto principal', 'causante');

    update public.crm_case_participants principal
    set details = principal.details || jsonb_build_object('rolesAdicionales', (
      select coalesce(jsonb_agg(distinct role order by role), '[]'::jsonb)
      from jsonb_array_elements_text((principal.details -> 'rolesAdicionales') || extra_roles) as roles(role)
    ))
    where firm_id = saved_case.firm_id and case_id = saved_case.id and is_principal;

    delete from public.crm_case_participants
    where firm_id = saved_case.firm_id and case_id = saved_case.id
      and contact_id = current_record.contact_id and not is_principal
      and lower(trim(role)) <> 'causante';

    update public.crm_case_participants
    set side = 'opposing', role_key = 'contrario'
    where firm_id = saved_case.firm_id and case_id = saved_case.id
      and side is null and lower(trim(role)) = 'contrario';

    select count(distinct contact_id), count(*) filter (where contact_id is null),
      (array_agg(distinct contact_id) filter (where contact_id is not null))[1]
      into deceased_count, missing_deceased_contacts, deceased_id
    from public.crm_case_participants
    where firm_id = saved_case.firm_id and case_id = saved_case.id
      and not is_principal and lower(trim(role)) = 'causante';

    if deceased_count = 1 and missing_deceased_contacts = 0 then
      select count(distinct value), min(value) into death_value_count, death_input
      from (
        select nullif(item #>> '{datosCausante,fechaFallecimiento}', '') as value
        from jsonb_array_elements(case
          when jsonb_typeof(source_opportunity.details -> 'otrosIntervinientes') = 'array'
            then source_opportunity.details -> 'otrosIntervinientes'
          else '[]'::jsonb
        end) as participants(item)
        where lower(item ->> 'contactoId') = deceased_id::text
          and lower(trim(item ->> 'rol')) = 'causante'
          and nullif(item ->> 'retiradoEn', '') is null
      ) as dates;
      if death_value_count = 1 and death_input ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        begin
          death_date := death_input::date;
        exception when invalid_datetime_format or datetime_field_overflow then
          death_date := null;
        end;
      end if;
      update public.crm_cases set deceased_contact_id = deceased_id, deceased_on = death_date
      where id = saved_case.id and firm_id = saved_case.firm_id returning * into saved_case;
      update public.crm_case_participants
      set details = details || jsonb_build_object('retiradoEn', now(), 'retiradoPor', auth.uid(), 'trasladadoACausante', true)
      where firm_id = saved_case.firm_id and case_id = saved_case.id
        and contact_id = deceased_id and not is_principal and lower(trim(role)) = 'causante';
    end if;

    missing_lead_data := public.crm_fill_case_from_accepted_lead(saved_case.id);$patch$;
begin
  select pg_get_functiondef(
    'public.crm_open_onboarding_case(uuid,integer,text,text,text,text,public.crm_priority,uuid,text,text)'::regprocedure
  ) into definition;
  if position(root_anchor in definition) = 0
    or position(loop_anchor in definition) = 0
    or position(completion_anchor in definition) = 0
    or position(fill_anchor in definition) = 0
  then
    raise exception 'Unexpected onboarding participant transfer implementation';
  end if;
  -- The loop resets once before parsing the contact and in two recovery paths.
  definition := overlay(definition placing loop_replacement from position(loop_anchor in definition)
    for char_length(loop_anchor));
  execute replace(replace(replace(definition, root_anchor, root_replacement),
    completion_anchor, completion_replacement), fill_anchor, fill_replacement);
end $$;

notify pgrst, 'reload schema';
