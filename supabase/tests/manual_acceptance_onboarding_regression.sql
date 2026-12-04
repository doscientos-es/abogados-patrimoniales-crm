-- Synthetic acceptance. Run only on an isolated test database.
begin;

do $$
declare
  actor uuid := gen_random_uuid(); firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid(); lead uuid := gen_random_uuid();
  quote jsonb := '{"version":2,"versionEnviada":2,"estado":"Enviado al cliente","referencia":"PRE-FIXTURE","importeEnviado":1210.25}'::jsonb;
  accepted jsonb := jsonb_build_object(
    'presupuesto', quote, 'contratacion', jsonb_build_object('decision','Aceptado verbalmente'),
    'aceptacion', jsonb_build_object('fecha', current_date::text, 'version', 2)
  );
  onboard public.crm_onboardings;
begin
  insert into auth.users(id,email) values (actor,actor::text||'@test.invalid');
  insert into public.crm_firms(id,name) values (firm,'Firma de pruebas');
  insert into public.crm_firm_members(firm_id,user_id,role,status) values (firm,actor,'owner','active');
  perform set_config('request.jwt.claim.sub', actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name)
    values (contact,firm,'TEST-'||contact::text,'person','lead','Contacto ficticio');
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage,details,assigned_to)
    values (lead,firm,contact,'TEST-'||lead::text,'Asunto ficticio','engagement',jsonb_build_object('presupuesto',quote),actor);

  begin
    perform public.crm_save_opportunity_details(lead,999,accepted,'won','Aceptado',null);
    raise exception 'A stale version was unexpectedly accepted';
  exception when serialization_failure then null;
  end;
  if exists (select 1 from public.crm_onboardings where opportunity_id=lead)
    then raise exception 'Onboarding must not be created for a failed acceptance'; end if;

  begin
    perform public.crm_save_opportunity_details(lead,1,accepted #- '{aceptacion,version}','won','Aceptado',null);
    raise exception 'A missing accepted version was unexpectedly accepted';
  exception when others then
    if sqlerrm <> 'A Lead can be accepted only after the sent quote version and client acceptance are recorded'
      then raise; end if;
  end;
  if exists (select 1 from public.crm_onboardings where opportunity_id=lead)
    then raise exception 'Onboarding must not be created without an accepted version'; end if;

  perform public.crm_save_opportunity_details(lead,1,accepted,'won','Aceptado',null);
  select * into strict onboard from public.crm_onboardings where opportunity_id=lead;
  if onboard.firm_id <> firm or onboard.contact_id <> contact or onboard.assigned_to is distinct from actor
     or onboard.quote_reference is distinct from 'PRE-FIXTURE' or onboard.quote_amount is distinct from 1210.25
     or onboard.proforma_sent_on is not null or onboard.phase <> 'proforma'
     then raise exception 'Expected the original quote and a pending proforma'; end if;

  begin
    perform public.crm_save_opportunity_details(lead,2,accepted,'won','Aceptado',null);
    raise exception 'Repeated stage transition unexpectedly succeeded';
  exception when others then
    if sqlerrm <> 'The opportunity is already in this stage' then raise; end if;
  end;
  if (select count(*) from public.crm_onboardings where opportunity_id=lead) <> 1
    then raise exception 'Acceptance must not duplicate onboarding'; end if;
end $$;

rollback;
