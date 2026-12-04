-- Fictitious fixtures only; everything rolls back.
begin;
do $$
declare
  actor uuid := gen_random_uuid();
  other_member uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  customer uuid := gen_random_uuid();
  unrelated_customer uuid := gen_random_uuid();
  lead_id uuid := gen_random_uuid();
  target_id uuid := gen_random_uuid();
  populated_id uuid := gen_random_uuid();
  mismatched_id uuid := gen_random_uuid();
  plan jsonb;
  applied jsonb;
  changed_case public.crm_cases;
  saved_line public.crm_case_workstreams;
begin
  insert into auth.users(id, email)
  values (actor, 'fixture-' || actor || '@test.invalid'),
         (other_member, 'fixture-' || other_member || '@test.invalid');
  insert into public.crm_firms(id, name) values (firm, 'Despacho ficticio');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
  values (firm, actor, 'owner', 'active'), (firm, other_member, 'lawyer', 'active');
  perform set_config('request.jwt.claim.sub', actor::text, true);
  insert into public.crm_contacts(id, firm_id, reference, nature, relationship, display_name, tax_id)
  values (customer, firm, 'TEST-' || customer, 'person', 'client', 'Cliente ficticio', 'TEST-' || customer),
         (unrelated_customer, firm, 'TEST-' || unrelated_customer, 'person', 'client', 'Otro cliente', 'TEST-' || unrelated_customer);
  insert into public.crm_opportunities(id, firm_id, contact_id, reference, title, stage, area, details)
  values (lead_id, firm, customer, 'TEST-' || lead_id, 'Lead ficticio', 'won', 'Arrendamientos',
    '{"aceptacion":{"version":1},"presupuesto":{"versionEnviada":2,"editor":{
      "actual":{"version":2,"lineas":[{"id":"nuevo","nombre":"No aceptado","servicioId":"catalog-a"}]},
      "anteriores":[{"version":1,"envio":{"fecha":"2026-01-01","copia":{"version":1,"lineas":[
        {"id":"aceptado","nombre":"Servicio acordado","servicioId":"catalog-a"},
        {"id":"aceptado","nombre":"Duplicado","servicioId":"catalog-a"},
        {"id":"suelto","nombre":"Concepto libre","servicioId":null}
      ]}}}]}}}');
  insert into public.crm_cases(id, firm_id, primary_contact_id, opportunity_id, title, area, matter_type, nature)
  values (target_id, firm, customer, lead_id, 'Expediente ficticio', '', 'Tipo existente', 'extrajudicial'),
         (populated_id, firm, customer, lead_id, 'Expediente ya completo', 'Materia existente', '', 'extrajudicial'),
         (mismatched_id, firm, unrelated_customer, lead_id, 'Lead de otro cliente', '', '', 'extrajudicial');
  insert into public.crm_case_workstreams(firm_id, case_id, title)
  values (firm, populated_id, 'Línea manual');

  execute 'set local role authenticated';
  plan := public.crm_fill_case_from_accepted_lead(target_id);
  if plan ->> 'area' is distinct from 'Arrendamientos'
    or (plan ->> 'line_count')::integer is distinct from 1 or plan ->> 'token' is null then
    raise exception 'Missing fields must be previewed from the exact accepted version';
  end if;
  if exists (select 1 from public.crm_case_workstreams where case_id = target_id) then
    raise exception 'Preview must not mutate';
  end if;
  begin
    perform public.crm_fill_case_from_accepted_lead(target_id, 'old');
    raise exception 'Stale or mismatched preview must not apply';
  exception when serialization_failure then null;
  end;

  applied := public.crm_fill_case_from_accepted_lead(target_id, plan ->> 'token');
  select * into changed_case from public.crm_cases where id = target_id;
  select * into saved_line from public.crm_case_workstreams where case_id = target_id;
  if (applied ->> 'line_count')::int is distinct from 1
    or changed_case.area is distinct from 'Arrendamientos'
    or changed_case.matter_type is distinct from 'Tipo existente'
    or saved_line.title is distinct from 'Servicio acordado'
    or saved_line.details ->> 'sourceQuoteVersion' is distinct from '1' then
    raise exception 'Only absent area and explicitly accepted service should be copied';
  end if;
  if public.crm_fill_case_from_accepted_lead(target_id, plan ->> 'token') is not null
    or (select count(*) from public.crm_case_workstreams where case_id = target_id) <> 1
    or public.crm_fill_case_from_accepted_lead(populated_id) is not null
    or public.crm_fill_case_from_accepted_lead(mismatched_id) is not null then
    raise exception 'Retry, manually populated case or lead bonded with another contact were not isolated';
  end if;
  perform set_config('request.jwt.claim.sub', other_member::text, true);
  if public.crm_fill_case_from_accepted_lead(target_id) is not null then
    raise exception 'An unassigned lawyer must not get case metadata';
  end if;
  execute 'reset role';
  if has_function_privilege('anon', 'public.crm_fill_case_from_accepted_lead(uuid,text)', 'execute') then
    raise exception 'Anonymous users must not execute this RPC';
  end if;
end $$;
rollback;
