-- Copy only demonstrably missing case data. Never infer a matter type from the
-- Lead's judicial nature; those are separate fields.
create function public.crm_fill_case_from_accepted_lead(
  target_case_id uuid,
  confirmed_plan text default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  target public.crm_cases;
  lead public.crm_opportunities;
  onboarding_lead_ids uuid[];
  frozen jsonb;
  accepted_version text;
  new_area text;
  lines jsonb := '[]'::jsonb;
  plan jsonb;
  plan_key text;
  line_count integer;
begin
  if auth.uid() is null or not public.crm_can_access_case(target_case_id) then return null; end if;
  if confirmed_plan is null then
    select * into target from public.crm_cases where id = target_case_id;
  else
    select * into target from public.crm_lock_case_for_edit(target_case_id);
  end if;
  if target.id is null or target.closed_on is not null or lower(trim(target.general_status)) in ('closed', 'cerrado') then return null; end if;

  select array_agg(distinct opportunity_id) into onboarding_lead_ids
    from public.crm_onboardings
    where firm_id = target.firm_id and case_id = target.id and contact_id = target.primary_contact_id
      and opportunity_id is not null;
  if coalesce(cardinality(onboarding_lead_ids), 0) > 1
    or (target.opportunity_id is not null and onboarding_lead_ids[1] is not null
      and target.opportunity_id <> onboarding_lead_ids[1]) then return null;
  end if;
  select * into lead from public.crm_opportunities
    where id = coalesce(target.opportunity_id, onboarding_lead_ids[1])
      and firm_id = target.firm_id and contact_id = target.primary_contact_id and stage = 'won';
  if lead.id is null then return null; end if;

  if trim(target.area) = '' and char_length(trim(lead.area)) between 1 and 160 then
    new_area := trim(lead.area);
  end if;

  accepted_version := lead.details #>> '{aceptacion,version}';
  if coalesce(accepted_version, '') ~ '^[1-9][0-9]{0,8}$' and not exists (
    select 1 from public.crm_case_workstreams
      where firm_id = target.firm_id and case_id = target.id
  ) then
    select q.snapshot into frozen from public.crm_quote_acceptance_links q
      where q.firm_id = target.firm_id and q.opportunity_id = lead.id
        and q.quote_version::text = accepted_version and q.accepted_at is not null
      order by q.accepted_at desc, q.id limit 1;

    if frozen is null then
      -- Manual acceptance relies on the frozen copy of that exact sent version.
      select v #> '{envio,copia}' into frozen from jsonb_array_elements(
        jsonb_build_array(lead.details #> '{presupuesto,editor,actual}') ||
        case when jsonb_typeof(lead.details #> '{presupuesto,editor,anteriores}') = 'array'
          then lead.details #> '{presupuesto,editor,anteriores}' else '[]'::jsonb end
      ) v where v ->> 'version' = accepted_version
        and v #>> '{envio,copia,version}' = accepted_version
        and nullif(v #>> '{envio,fecha}', '') is not null
      limit 1;
    end if;

    -- Catalog services are explicit in the quote schema. Free-text items can be
    -- supplies, extras, etc. and are not assumed to be operative work.
    if jsonb_typeof(frozen -> 'lineas') = 'array' then
      select coalesce(jsonb_agg(jsonb_build_object('id', candidates.id, 'title', candidates.title)
        order by candidates.ordinal), '[]'::jsonb) into lines
      from (
        select distinct on (entry ->> 'id') entry ->> 'id' as id,
          trim(entry ->> 'nombre') as title, ordinal
        from jsonb_array_elements(frozen -> 'lineas') with ordinality as quote_lines(entry, ordinal)
        where jsonb_typeof(entry -> 'id') = 'string'
          and char_length(trim(entry ->> 'id')) between 1 and 150
          and jsonb_typeof(entry -> 'servicioId') = 'string'
          and char_length(trim(entry ->> 'servicioId')) between 1 and 150
          and jsonb_typeof(entry -> 'nombre') = 'string'
          and char_length(trim(entry ->> 'nombre')) between 1 and 300
        order by entry ->> 'id', ordinal
      ) candidates;
    end if;
  end if;

  line_count := jsonb_array_length(lines);
  if new_area is null and line_count = 0 then return null; end if;
  plan := jsonb_build_object('area', new_area, 'lineas', lines);
  -- This fingerprint is only a stale-preview guard; authorization is checked separately.
  plan_key := md5(jsonb_build_array(target.id, target.version, lead.id, lead.version,
    accepted_version, plan)::text);
  if confirmed_plan is null then
    return jsonb_build_object('token', plan_key, 'area', new_area, 'line_count', line_count);
  end if;
  if confirmed_plan is distinct from plan_key then
    raise exception 'Case or lead changed; reload the preview' using errcode = '40001';
  end if;

  if new_area is not null then
    update public.crm_cases set area = new_area where id = target.id and firm_id = target.firm_id;
  end if;
  insert into public.crm_case_workstreams (firm_id, case_id, title, sort_order, details)
    select target.firm_id, target.id, entry ->> 'title', ordinal::integer,
      jsonb_build_object('source', 'accepted_quote', 'sourceOpportunityId', lead.id,
        'sourceQuoteVersion', accepted_version::integer, 'sourceQuoteLineId', entry ->> 'id')
    from jsonb_array_elements(lines) with ordinality as planned(entry, ordinal);

  return jsonb_build_object('area', new_area, 'line_count', line_count);
end;
$$;

revoke all on function public.crm_fill_case_from_accepted_lead(uuid, text) from public, anon, authenticated;
grant execute on function public.crm_fill_case_from_accepted_lead(uuid, text) to authenticated;
notify pgrst, 'reload schema';
