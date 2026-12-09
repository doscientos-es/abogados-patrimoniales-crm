-- Preparación del envío del manual por email. Run only on an isolated test database.
begin;
do $$
declare
  f uuid := gen_random_uuid();
  text_firm uuid := gen_random_uuid();
  no_manual_firm uuid := gen_random_uuid();
  admin uuid := gen_random_uuid();
  lawyer uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  text_contact uuid := gen_random_uuid();
  no_manual_contact uuid := gen_random_uuid();
  no_email_contact uuid := gen_random_uuid();
  lead uuid := gen_random_uuid();
  no_recibi_lead uuid := gen_random_uuid();
  text_lead uuid := gen_random_uuid();
  no_manual_lead uuid := gen_random_uuid();
  no_email_lead uuid := gen_random_uuid();
  onboarding public.crm_onboardings;
  prepared jsonb;
  pdf text := f::text || '/' || gen_random_uuid()::text || '.pdf';
  business_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[admin,lawyer,outsider]) actor;
  insert into public.crm_firms(id,name)
  values (f,'Prueba manual email'),(text_firm,'Manual de texto'),(no_manual_firm,'Sin manual');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values (f,admin,'owner','active'),(f,lawyer,'lawyer','active'),
        (text_firm,admin,'owner','active'),(text_firm,lawyer,'lawyer','active'),
        (no_manual_firm,admin,'owner','active'),(no_manual_firm,lawyer,'lawyer','active');
  insert into public.crm_profiles(id,display_name) values (lawyer,'Abogada de pruebas');
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name,email)
  values (contact,f,'TEST-'||contact::text,'person','client','Cliente de pruebas','cliente@test.invalid'),
         (text_contact,text_firm,'TEST-'||text_contact::text,'person','client','Cliente de texto','texto@test.invalid'),
         (no_manual_contact,no_manual_firm,'TEST-'||no_manual_contact::text,'person','client','Cliente sin manual','sinmanual@test.invalid'),
         (no_email_contact,f,'TEST-'||no_email_contact::text,'person','client','Sin email',null);
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage)
  values (lead,f,contact,'TEST-'||lead::text,'Asunto ficticio','won'),
         (no_recibi_lead,f,contact,'TEST-'||no_recibi_lead::text,'Asunto sin recibí','won'),
         (text_lead,text_firm,text_contact,'TEST-'||text_lead::text,'Asunto de texto','won'),
         (no_manual_lead,no_manual_firm,no_manual_contact,'TEST-'||no_manual_lead::text,'Asunto sin manual','won'),
         (no_email_lead,f,no_email_contact,'TEST-'||no_email_lead::text,'Asunto sin email','won');
  insert into storage.objects(id,bucket_id,name,owner_id,metadata) values
    (gen_random_uuid(),'crm-client-manuals',pdf,admin::text,'{"mimetype":"application/pdf"}');
  insert into public.crm_client_manual_versions(firm_id,version,title,body,pdf_path,office_phone,office_email,created_by)
  values (f,1,'Manual del cliente','Manual adjunto en PDF.',pdf,'944029988','info@abogadospatrimoniales.es',admin),
         (text_firm,1,'Manual de texto','Hola {cliente}','','','',admin);

  perform set_config('request.jwt.claim.sub', admin::text, true);
  select * into onboarding from public.crm_create_onboarding(
    f,contact,lead,'Asunto ficticio','PR-TEST',100,admin,current_date,'');
  select * into onboarding from public.crm_confirm_onboarding_receipt(
    onboarding.id,onboarding.version,100,business_today,'transfer','');
  select * into onboarding from public.crm_request_onboarding_handoff(
    onboarding.id,onboarding.version,lawyer,'Entrega de prueba');
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  select * into onboarding from public.crm_sign_onboarding_handoff(onboarding.id,onboarding.version);
  perform set_config('request.jwt.claim.sub', admin::text, true);
  if onboarding.handoff_signed_at is null then
    raise exception 'El RECIBÍ debe quedar firmado en el fixture';
  end if;

  -- Un ajeno al despacho no prepara el envío.
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  begin
    perform public.crm_prepare_client_manual_send(onboarding.id,onboarding.version);
    raise exception 'Un ajeno preparó el envío del manual';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', admin::text, true);

  -- Una versión obsoleta del onboarding se rechaza.
  begin
    perform public.crm_prepare_client_manual_send(onboarding.id,onboarding.version+1);
    raise exception 'Se aceptó una versión obsoleta del onboarding';
  exception when serialization_failure then null;
  end;

  -- Antes del RECIBÍ no se prepara el envío.
  select * into onboarding from public.crm_create_onboarding(
    f,contact,no_recibi_lead,'Asunto sin recibí','PR-NORECIBI',100,admin,current_date,'');
  begin
    perform public.crm_prepare_client_manual_send(onboarding.id,onboarding.version);
    raise exception 'Se preparó el envío antes del RECIBÍ';
  exception when others then
    if sqlerrm <> 'El manual se envía después del RECIBÍ y antes de abrir el expediente' then raise; end if;
  end;

  -- Un manual solo de texto no se envía como PDF.
  select * into onboarding from public.crm_create_onboarding(
    text_firm,text_contact,text_lead,'Asunto de texto','PR-TEXTO',100,admin,current_date,'');
  select * into onboarding from public.crm_confirm_onboarding_receipt(
    onboarding.id,onboarding.version,100,business_today,'transfer','');
  select * into onboarding from public.crm_request_onboarding_handoff(
    onboarding.id,onboarding.version,lawyer,'Entrega de prueba');
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  select * into onboarding from public.crm_sign_onboarding_handoff(onboarding.id,onboarding.version);
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.crm_prepare_client_manual_send(onboarding.id,onboarding.version);
    raise exception 'Se preparó el envío de un manual sin PDF';
  exception when others then
    if sqlerrm <> 'El manual vigente no es un PDF' then raise; end if;
  end;

  -- Sin manual publicado no se prepara el envío.
  select * into onboarding from public.crm_create_onboarding(
    no_manual_firm,no_manual_contact,no_manual_lead,'Asunto sin manual','PR-NOMANUAL',100,admin,current_date,'');
  select * into onboarding from public.crm_confirm_onboarding_receipt(
    onboarding.id,onboarding.version,100,business_today,'transfer','');
  select * into onboarding from public.crm_request_onboarding_handoff(
    onboarding.id,onboarding.version,lawyer,'Entrega de prueba');
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  select * into onboarding from public.crm_sign_onboarding_handoff(onboarding.id,onboarding.version);
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.crm_prepare_client_manual_send(onboarding.id,onboarding.version);
    raise exception 'Se preparó el envío sin manual publicado';
  exception when others then
    if sqlerrm <> 'El despacho no tiene un manual publicado' then raise; end if;
  end;

  -- Sin email del cliente no se prepara el envío.
  select * into onboarding from public.crm_create_onboarding(
    f,no_email_contact,no_email_lead,'Asunto sin email','PR-NOEMAIL',100,admin,current_date,'');
  select * into onboarding from public.crm_confirm_onboarding_receipt(
    onboarding.id,onboarding.version,100,business_today,'transfer','');
  select * into onboarding from public.crm_request_onboarding_handoff(
    onboarding.id,onboarding.version,lawyer,'Entrega de prueba');
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  select * into onboarding from public.crm_sign_onboarding_handoff(onboarding.id,onboarding.version);
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.crm_prepare_client_manual_send(onboarding.id,onboarding.version);
    raise exception 'Se preparó el envío sin email del cliente';
  exception when others then
    if sqlerrm <> 'El cliente no tiene un email registrado' then raise; end if;
  end;

  -- Caso válido: resuelve destinatario, versión y PDF vigente.
  select * into onboarding from public.crm_onboardings where quote_reference='PR-TEST';
  select public.crm_prepare_client_manual_send(onboarding.id,onboarding.version) into prepared;
  if prepared->>'contact_email' <> 'cliente@test.invalid'
    or (prepared->>'manual_version')::integer <> 1
    or prepared->>'pdf_path' <> pdf
    or prepared->>'lawyer_name' <> 'Abogada de pruebas'
    or prepared->>'manual_title' <> 'Manual del cliente'
    then raise exception 'La preparación no devolvió los datos del envío';
  end if;
end $$;
rollback;
