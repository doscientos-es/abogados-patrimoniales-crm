begin;
create function pg_temp.reject_initial_task() returns trigger
language plpgsql as $$
begin
  if new.title='Revisar arranque' and current_setting('lex.test_fail_initial_task',true)='yes'
  then raise exception 'Initial task insert failed for the regression'; end if;
  return new;
end $$;
create trigger reject_initial_task before insert on public.crm_tasks
for each row execute function pg_temp.reject_initial_task();

do $$
declare
  firm uuid := gen_random_uuid(); other_firm uuid := gen_random_uuid();
  author uuid := gen_random_uuid(); receiver uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid(); contact_id uuid := gen_random_uuid();
  paid_lead uuid := gen_random_uuid(); unpaid_lead uuid := gen_random_uuid();
  paid public.crm_onboardings; unpaid public.crm_onboardings;
  opened public.crm_cases; kickoff public.crm_tasks;
  business_today date := (now() at time zone 'Europe/Madrid')::date;
  no_provision_reason constant text := 'Inicio sin provisión autorizado: prueba';
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[author,receiver,outsider]) actor;
  insert into public.crm_firms(id,name) values (firm,'Prueba LEX'),(other_firm,'Otro despacho');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(firm,author,'owner','active'),(firm,receiver,'lawyer','active'),
        (other_firm,outsider,'owner','active');
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name)
  values(contact_id,firm,'TEST-'||contact_id::text,'person','client','Contacto ficticio');
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage)
  values(paid_lead,firm,contact_id,'TEST-'||paid_lead::text,'Asunto pagado','won'),
        (unpaid_lead,firm,contact_id,'TEST-'||unpaid_lead::text,'Asunto sin provisión','won');
  -- A pre-existing or directly created case must not acquire an automatic task.
  insert into public.crm_cases(firm_id,primary_contact_id,title,nature,assigned_to)
  values(firm,contact_id,'Expediente previo','extrajudicial',author) returning * into opened;
  if exists(select from public.crm_tasks where case_id=opened.id) then
    raise exception 'La tarea solo nace al abrir por onboarding';
  end if;
  select * into paid from public.crm_create_onboarding(firm,contact_id,paid_lead,'Asunto pagado','PR-PAID',100,author,business_today,'');
  select * into unpaid from public.crm_create_onboarding(firm,contact_id,unpaid_lead,'Asunto sin provisión','PR-UNPAID',100,author,business_today,'');
  select * into paid from public.crm_confirm_onboarding_receipt(
    paid.id,paid.version,100,business_today,'transfer',''
  );
  select * into paid from public.crm_request_onboarding_handoff(paid.id,paid.version,receiver,'Entrega de prueba');
  perform set_config('request.jwt.claim.sub',receiver::text,true);
  select * into paid from public.crm_sign_onboarding_handoff(paid.id,paid.version);
  perform set_config('request.jwt.claim.sub',author::text,true);
  perform public.crm_publish_client_manual(firm,0,'Bienvenida','Texto de prueba','','');
  select * into paid from public.crm_record_client_manual_delivery(paid.id,paid.version,1,business_today,'email');
  -- An unrelated Lead next action must remain independent.
  insert into public.crm_tasks(firm_id,opportunity_id,title,is_next_action,assigned_to)
  values(firm,paid_lead,'Siguiente paso del lead',true,author);
  select * into opened from public.crm_open_onboarding_case(
    paid.id,paid.version,'Asunto pagado','','','extrajudicial','high',author,'',''
  );
  select * into strict kickoff from public.crm_tasks where case_id=opened.id;
  if kickoff.title <> 'Revisar arranque' or not kickoff.is_next_action
    or kickoff.status <> 'pending' or kickoff.firm_id is distinct from firm
    or kickoff.priority <> 'high' or kickoff.assigned_to is distinct from receiver
    or kickoff.created_by is distinct from author or kickoff.opportunity_id is not null then
    raise exception 'La siguiente acción debe enlazar el expediente y quedar a nombre del receptor';
  end if;
  if not exists(
    select from public.crm_task_events where task_id=kickoff.id and actor_id=author and event_type='created'
  ) then raise exception 'Falta el evento de creación con el actor'; end if;
  if not exists(select from public.crm_tasks where opportunity_id=paid_lead and is_next_action)
  then raise exception 'Se ha eliminado la acción independiente del lead'; end if;

  begin
    perform public.crm_open_onboarding_case(
      paid.id,paid.version,'Reintento','','','extrajudicial','medium',author,'',''
    );
    raise exception 'Se ha podido abrir dos veces';
  exception when serialization_failure then null;
  end;
  select * into paid from public.crm_onboardings where id=paid.id;
  begin
    perform public.crm_open_onboarding_case(
      paid.id,paid.version,'Reintento actualizado','','','extrajudicial','medium',author,'',''
    );
    raise exception 'Se ha podido volver a abrir un onboarding vinculado';
  exception when others then
    if sqlerrm <> 'A case is already linked to this onboarding' then raise; end if;
  end;
  if (select count(*) from public.crm_tasks where case_id=opened.id)<>1 then
    raise exception 'Un reintento ha duplicado la tarea';
  end if;

  begin
    perform public.crm_open_onboarding_case(
      unpaid.id,unpaid.version,'Receptor ajeno','','','extrajudicial','medium',outsider,'',no_provision_reason
    );
    raise exception 'Se permitió asignar el expediente a otro despacho';
  exception when others then
    if sqlerrm <> 'Case assignee must be an active member of the same firm' then raise; end if;
  end;
  perform set_config('lex.test_fail_initial_task','yes',true);
  begin
    perform public.crm_open_onboarding_case(
      unpaid.id,unpaid.version,'Fallo sintético','','','extrajudicial','medium',null,'',no_provision_reason
    );
    raise exception 'Se abrió el expediente pese al fallo de la tarea';
  exception when others then
    if sqlerrm <> 'Initial task insert failed for the regression' then raise; end if;
  end;
  if exists(select from public.crm_cases where opportunity_id=unpaid_lead)
    or exists(select from public.crm_onboardings where id=unpaid.id and case_id is not null)
    or exists(select from public.crm_onboarding_events where onboarding_id=unpaid.id and event_type='case_opened')
  then raise exception 'El fallo de la tarea debe revertir toda la apertura'; end if;
  perform set_config('lex.test_fail_initial_task','no',true);
  select * into opened from public.crm_open_onboarding_case(
    unpaid.id,unpaid.version,'Sin provisión','','','extrajudicial','medium',null,'',no_provision_reason
  );
  if opened.assigned_to is not null or not exists(
    select from public.crm_tasks where case_id=opened.id and assigned_to=author and is_next_action
  ) then raise exception 'La excepción sin asignar conserva el expediente y deja la revisión al autorizante'; end if;
end $$;

set constraints all immediate;
rollback;
