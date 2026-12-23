-- Authenticated fictitious onboarding, rolled back at the end.
begin;
do $$
declare
  actor uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  client uuid := gen_random_uuid();
  counterpart uuid := gen_random_uuid();
  deceased uuid := gen_random_uuid();
  lead uuid := gen_random_uuid();
  work public.crm_onboardings;
  opened public.crm_cases;
  today date := (now() at time zone 'Europe/Madrid')::date;
begin
  insert into auth.users(id, email) values (actor, actor || '@test.invalid');
  insert into public.crm_firms(id, name) values (firm, 'Despacho ficticio');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
  values (firm, actor, 'owner', 'active');
  perform set_config('request.jwt.claim.sub', actor::text, true);
  insert into public.crm_contacts(id, firm_id, reference, nature, relationship, display_name)
  values (client, firm, 'TEST-' || client, 'person', 'client', 'Clienta ficticia'),
         (counterpart, firm, 'TEST-' || counterpart, 'person', 'counterparty', 'Contrario ficticio'),
         (deceased, firm, 'TEST-' || deceased, 'person', 'third_party', 'Causante ficticio');
  insert into public.crm_opportunities(id, firm_id, contact_id, reference, title, stage, area, details)
  values (lead, firm, client, 'TEST-' || lead, 'Herencia ficticia', 'won', 'Sucesiones',
    jsonb_build_object(
      'rolContacto', jsonb_build_object('rol', 'Cliente'),
      'aceptacion', '{"version": 1}'::jsonb,
      'presupuesto', '{"editor":{"actual":{"version":1,"envio":{"fecha":"2026-07-14","copia":{"version":1,"lineas":[{"id":"one","nombre":"Servicio acordado","servicioId":"catalog-a"}]}}}}}'::jsonb,
      'otrosIntervinientes', jsonb_build_array(
        jsonb_build_object('contactoId', client, 'nombre', 'Clienta ficticia', 'rol', 'Heredera'),
        jsonb_build_object('contactoId', counterpart, 'nombre', 'Contrario ficticio', 'rol', 'Contrario'),
        jsonb_build_object('contactoId', deceased, 'nombre', 'Causante ficticio', 'rol', 'Causante',
          'datosCausante', jsonb_build_object('fechaFallecimiento', '2026-07-14'))
      )
    ));

  select * into work from public.crm_create_onboarding(firm,client,lead,
    'Herencia ficticia','PR-FICTICIO',100,actor,today,'');
  select * into opened from public.crm_open_onboarding_case(work.id,work.version,
    'Herencia ficticia','','','extrajudicial','medium',actor,'',
    'Inicio sin provisión autorizado: prueba');

  if (select count(*) from public.crm_case_participants
      where case_id = opened.id and contact_id = client and not (details ? 'retiradoEn')) <> 1
    or not exists(select from public.crm_case_participants where case_id = opened.id
      and contact_id = client and is_principal and details -> 'rolesAdicionales' ? 'Heredera')
    or not exists(select from public.crm_case_participants where case_id = opened.id
      and contact_id = counterpart and side = 'opposing' and role_key = 'contrario')
    or opened.deceased_contact_id is distinct from deceased
    or opened.deceased_on is distinct from '2026-07-14'::date
    or exists(select from public.crm_case_participants where case_id = opened.id
      and contact_id = deceased and not (details ? 'retiradoEn'))
    or not exists(select from public.crm_case_workstreams where case_id = opened.id
      and title = 'Servicio acordado' and details ->> 'sourceQuoteVersion' = '1')
  then raise exception 'La apertura no trasladó los roles, el causante y el presupuesto como se esperaba'; end if;

  select * into work from public.crm_onboardings where id = work.id;
  begin
    perform public.crm_open_onboarding_case(work.id,work.version,
      'Reintento','','','extrajudicial','medium',actor,'','Inicio sin provisión autorizado: prueba');
    raise exception 'Se pudo abrir dos veces';
  exception when others then
    if sqlerrm <> 'A case is already linked to this onboarding' then raise; end if;
  end;
  if (select count(*) from public.crm_cases where opportunity_id = lead) <> 1
    or (select count(*) from public.crm_case_workstreams where case_id = opened.id) <> 1
  then raise exception 'Se duplicaron registros de apertura'; end if;
end $$;
rollback;
