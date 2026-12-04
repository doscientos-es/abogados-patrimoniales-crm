-- Fictitious fixtures only; everything rolls back.
begin;
do $$
declare
  actor uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  firm uuid:=gen_random_uuid(); customer uuid:=gen_random_uuid(); lead uuid:=gen_random_uuid();
  target_case uuid:=gen_random_uuid(); other_case uuid:=gen_random_uuid();
  onboarding public.crm_onboardings; receipt public.crm_onboarding_receipts;
  eur_invoice uuid:=gen_random_uuid(); usd_invoice uuid:=gen_random_uuid(); unrelated_invoice uuid:=gen_random_uuid();
  result jsonb; scope text; id uuid; received_on date:=current_date;
begin
  insert into auth.users(id,email) values (actor,'fixture-'||actor||'@test.invalid'),(outsider,'fixture-'||outsider||'@test.invalid');
  insert into public.crm_firms(id,name) values (firm,'Economía ficticia');
  insert into public.crm_firm_members(firm_id,user_id,role,status) values (firm,actor,'owner','active');
  perform set_config('request.jwt.claim.sub',actor::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name)
  values(customer,firm,'TEST-'||customer,'person','client','Cliente ficticio');
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage,details)
  values(lead,firm,customer,'TEST-'||lead,'Asunto ficticio','won',
    '{"aceptacion":{"version":1},"presupuesto":{"versionEnviada":2,"referencia":"PRE-NUEVO","importeEnviado":999,
        "editor":{"actual":{"version":2},"anteriores":[{"version":1,"envio":{"copia":{"referencia":"PRE-ACEPTADO","instantanea":{"totales":{"total":70000}}}}}]}}}');
  select * into onboarding from public.crm_create_onboarding(firm,customer,lead,'Asunto ficticio','PRE-ACEPTADO',700,actor,received_on,'');
  result:=public.crm_matter_economy('lead',lead);
  if (result->>'quote_cents')::integer is distinct from 70000 or result->>'quote_reference' is distinct from 'PRE-ACEPTADO'
    or (result->>'quote_accepted')::boolean is distinct from true then
    raise exception 'The accepted snapshot must win over the more recent sent quote';
  end if;
  select * into onboarding from public.crm_confirm_onboarding_receipt(onboarding.id,onboarding.version,100,received_on,'transfer','');
  result:=public.crm_matter_economy('onboarding',onboarding.id);
  if (result->>'collected_cents')::integer is distinct from 10000 or (result->>'invoice_count')::integer is distinct from 0 then
    raise exception 'The provision must be visible even before the case or any invoice exists';
  end if;
  insert into public.crm_cases(id,firm_id,primary_contact_id,opportunity_id,title,nature)
  values(target_case,firm,customer,lead,'Asunto ficticio','extrajudicial'),
        (other_case,firm,customer,null,'Otro asunto del mismo cliente','extrajudicial');
  update public.crm_onboardings set case_id=target_case where crm_onboardings.id=onboarding.id;
  insert into public.crm_invoices(id,firm_id,case_id,contact_id,invoice_number,concept,currency,net_amount,status,issued_on)
  values (eur_invoice,firm,target_case,customer,1,'Servicios ficticios','EUR',500,'issued',received_on),
         (usd_invoice,firm,target_case,customer,2,'Servicios ficticios','USD',500,'issued',received_on),
         (unrelated_invoice,firm,other_case,customer,3,'Otra factura','EUR',500,'issued',received_on);
  select * into receipt from public.crm_onboarding_receipts where onboarding_id=onboarding.id;
  perform public.crm_apply_onboarding_receipt(receipt.id,eur_invoice,null);
  perform public.crm_register_invoice_payment(eur_invoice,100,received_on,'transfer','Second, separate payment');
  perform public.crm_register_invoice_payment(usd_invoice,250,received_on,'transfer','Foreign currency');
  perform public.crm_register_invoice_payment(unrelated_invoice,250,received_on,'transfer','Other case');

  execute 'set local role authenticated';
  for scope,id in select * from (values ('lead',lead),('onboarding',onboarding.id),('case',target_case)) x(scope,id) loop
    result:=public.crm_matter_economy(scope,id);
    if (result->>'quote_cents')::integer is distinct from 70000
      or (result->>'collected_cents')::integer is distinct from 20000
      or (result->>'receipts_cents')::integer is distinct from 10000
      or (result->>'invoice_count')::integer is distinct from 2
      or (result->>'non_eur_invoices')::boolean is distinct from true then
      raise exception 'Linked provision double counted, unrelated payment leaked, or inconsistent scope: %',scope;
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub',outsider::text,true);
  if public.crm_matter_economy('lead',lead) is not null or public.crm_matter_economy('case',target_case) is not null
    or public.crm_matter_economy('onboarding',onboarding.id) is not null then
    raise exception 'A user from outside the firm must not see the economic summary';
  end if;
  execute 'reset role';
  if has_function_privilege('anon','public.crm_matter_economy(text,uuid)','execute') then
    raise exception 'Anonymous users must not execute the read model';
  end if;
end $$;
rollback;
