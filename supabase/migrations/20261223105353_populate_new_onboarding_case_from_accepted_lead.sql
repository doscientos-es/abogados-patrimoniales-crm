-- Use the same frozen accepted quote and duplicate protection as manual completion.
-- Only newly opened onboarding cases pass through this path.
do $$
declare
  definition text;
  anchor constant text := $anchor$  return saved_case;$anchor$;
  replacement constant text := $patch$  declare
    missing_lead_data jsonb;
  begin
    missing_lead_data := public.crm_fill_case_from_accepted_lead(saved_case.id);
    if missing_lead_data ->> 'token' is not null then
      perform public.crm_fill_case_from_accepted_lead(saved_case.id, missing_lead_data ->> 'token');
      select * into saved_case from public.crm_cases where id = saved_case.id;
    end if;
  end;
  return saved_case;$patch$;
begin
  select pg_get_functiondef(
    'public.crm_open_onboarding_case(uuid,integer,text,text,text,text,public.crm_priority,uuid,text,text)'::regprocedure
  ) into definition;
  if position(anchor in definition) = 0
    or position('set case_id = saved_case.id' in definition) = 0
    or position('crm_fill_case_from_accepted_lead' in definition) <> 0
  then
    raise exception 'Unexpected onboarding case opening implementation';
  end if;
  execute replace(definition, anchor, replacement);
end $$;

notify pgrst, 'reload schema';
