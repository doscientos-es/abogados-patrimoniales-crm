begin;
do $$
declare
  f uuid:=gen_random_uuid(); outsider_firm uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); lead uuid:=gen_random_uuid();
  author uuid:=gen_random_uuid(); receiver uuid:=gen_random_uuid(); colleague uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid(); invited uuid:=gen_random_uuid();
  onboarding public.crm_onboardings; opened public.crm_cases;
  v integer; wrong_recipient uuid;
  business_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[author,receiver,colleague,outsider,invited]) actor;
  insert into public.crm_firms(id,name) values (f,'Prueba LEX'),(outsider_firm,'Otro despacho');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(f,author,'owner','active'),(f,receiver,'lawyer','active'),(f,colleague,'lawyer','active'),
        (f,invited,'lawyer','invited'),(outsider_firm,outsider,'owner','active');
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name)
  values(c,f,'TEST-'||c::text,'person','client','Contacto ficticio');
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage)
  values(lead,f,c,'TEST-'||lead::text,'Asunto ficticio','won');
  select * into onboarding from public.crm_create_onboarding(f,c,lead,'Asunto ficticio','PR-TEST',100,author,current_date,'');
  begin
    perform public.crm_request_onboarding_handoff(onboarding.id,onboarding.version,receiver,'');
    raise exception 'Se ha permitido traspasar antes de cotejar el pago';
  exception when others then
    if sqlerrm not like 'El traspaso requiere pago cotejado%' then raise; end if;
  end;
  select * into onboarding from public.crm_confirm_onboarding_receipt(
    onboarding.id,onboarding.version,100,business_today,'transfer',''
  );
  begin
    perform public.crm_open_onboarding_case(onboarding.id,onboarding.version,'Asunto ficticio','','','extrajudicial','medium',author,'','');
    raise exception 'Se ha permitido abrir sin RECIBÍ';
  exception when others then
    if sqlerrm <> 'El abogado receptor debe firmar el RECIBÍ antes de abrir el expediente' then raise; end if;
  end;
  foreach wrong_recipient in array array[outsider,invited] loop
    begin
      perform public.crm_request_onboarding_handoff(onboarding.id,onboarding.version,wrong_recipient,'');
      raise exception 'Se ha admitido un receptor de otro despacho o inactivo';
    exception when others then
      if sqlerrm <> 'Selecciona un abogado en activo del despacho' then raise; end if;
    end;
  end loop;

  select * into onboarding from public.crm_request_onboarding_handoff(onboarding.id,onboarding.version,receiver,'Entrega de prueba');
  if onboarding.assigned_to is distinct from author then
    raise exception 'El responsable no debe cambiar antes de firmar';
  end if;
  v:=onboarding.version;
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  begin
    perform public.crm_sign_onboarding_handoff(onboarding.id,v);
    raise exception 'Otro abogado ha firmado por el receptor';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',receiver::text,true);
  begin
    perform public.crm_sign_onboarding_handoff(onboarding.id,v-1);
    raise exception 'Se ha permitido firmar una versión obsoleta';
  exception when serialization_failure then null;
  end;
  select * into onboarding from public.crm_sign_onboarding_handoff(onboarding.id,v);
  if onboarding.assigned_to is distinct from receiver or onboarding.handoff_signed_at is null then
    raise exception 'La firma debe actualizar el responsable y guardar fecha';
  end if;
  perform public.crm_sign_onboarding_handoff(onboarding.id,v);
  if (select count(*) from public.crm_onboarding_events where onboarding_id=onboarding.id and event_type='handoff_signed')<>1 then
    raise exception 'Un reintento no debe duplicar el RECIBÍ';
  end if;

  perform set_config('request.jwt.claim.sub',author::text,true);
  begin
    perform public.crm_open_onboarding_case(onboarding.id,onboarding.version,'Asunto ficticio','','','extrajudicial','medium',author,'','');
    raise exception 'Se abrió el expediente sin manual publicado';
  exception when others then
    if sqlerrm <> 'Publica el manual del cliente antes de abrir el expediente' then raise; end if;
  end;
  perform public.crm_publish_client_manual(f,0,'Bienvenida','Texto de prueba','','');
  begin
    perform public.crm_open_onboarding_case(onboarding.id,onboarding.version,'Asunto ficticio','','','extrajudicial','medium',author,'','');
    raise exception 'Se abrió el expediente sin entregar el manual publicado';
  exception when others then
    if sqlerrm <> 'Registra la entrega del manual antes de abrir el expediente' then raise; end if;
  end;
  begin
    perform public.crm_record_client_manual_delivery(onboarding.id,onboarding.version,2,business_today,'email');
    raise exception 'Se registró una versión inexistente';
  exception when others then
    if sqlerrm <> 'La versión del manual no está disponible en este despacho' then raise; end if;
  end;
  v:=onboarding.version;
  select * into onboarding from public.crm_record_client_manual_delivery(onboarding.id,v,1,business_today,'email');
  perform public.crm_record_client_manual_delivery(onboarding.id,v,1,business_today,'email');
  if (select count(*) from public.crm_onboarding_events where onboarding_id=onboarding.id
      and event_type='manual_delivery_recorded' and actor_id=author)<>1 then
    raise exception 'Debe constar un único evento de entrega con su actor';
  end if;
  perform set_config('request.jwt.claim.sub',receiver::text,true);
  select * into opened from public.crm_open_onboarding_case(onboarding.id,onboarding.version,'Asunto ficticio','','','extrajudicial','medium',colleague,'','');
  if opened.assigned_to is distinct from receiver or opened.opportunity_id is distinct from lead then
    raise exception 'El nuevo expediente debe heredar el receptor del RECIBÍ y el lead';
  end if;
end $$;
rollback;
