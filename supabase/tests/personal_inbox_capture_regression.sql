begin;
do $$
declare
  firm uuid := gen_random_uuid(); second_firm uuid := gen_random_uuid();
  author uuid := gen_random_uuid(); colleague uuid := gen_random_uuid(); outsider uuid := gen_random_uuid();
  contact uuid := gen_random_uuid(); other_contact uuid := gen_random_uuid();
  case_id uuid; other_case_id uuid; linked_task uuid; legacy uuid;
  capture_id uuid; routed public.crm_tasks; retry public.crm_tasks;
  due_on constant date := date '2026-12-09';
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[author,colleague,outsider]) actor;
  insert into public.crm_firms(id,name) values (firm,'Prueba Inbox'),(second_firm,'Otro despacho');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(firm,author,'owner','active'),(firm,colleague,'lawyer','active'),(second_firm,outsider,'owner','active');
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name) values
    (contact, firm,'TEST-'||contact::text,'person','client','Contacto ficticio'),
    (other_contact,second_firm,'TEST-'||other_contact::text,'person','client','Otro contacto');
  insert into public.crm_cases(firm_id,primary_contact_id,title,nature)
  values(firm,contact,'Expediente propio','extrajudicial') returning id into case_id;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  insert into public.crm_cases(firm_id,primary_contact_id,title,nature)
  values(second_firm,other_contact,'Expediente ajeno','extrajudicial') returning id into other_case_id;
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.crm_tasks(firm_id,case_id,title,assigned_to)
  values(firm,case_id,'Tarea vinculada autoasignada',author) returning id into linked_task;
  if exists (select from public.crm_task_inbox_items where task_id=linked_task) then
    raise exception 'Se volvió a añadir una tarea vinculada al Inbox';
  end if;
  insert into public.crm_task_inbox_items(firm_id,user_id,task_id,stage)
  values(firm,author,linked_task,'weekly_review') returning id into legacy;

  execute 'set local role authenticated';
  insert into public.crm_task_inbox_items(firm_id,user_id,capture_text,capture_notes,capture_due_on,stage)
  values(firm,author,'Revisar facturación','Este mes',due_on,'later') returning id into capture_id;

  perform set_config('request.jwt.claim.sub',colleague::text,true);
  if exists (select from public.crm_task_inbox_items where id=capture_id) then
    raise exception 'Otra persona del mismo despacho vio la captura personal';
  end if;
  begin
    perform public.crm_route_personal_capture(capture_id,case_id,colleague,due_on);
    raise exception 'Se permitió enrutar la captura de otra persona';
  exception when no_data_found then null;
  end;

  perform set_config('request.jwt.claim.sub',author::text,true);
  begin
    perform public.crm_route_personal_capture(capture_id,other_case_id,colleague,due_on);
    raise exception 'Se permitió cambiar de despacho';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_route_personal_capture(capture_id,case_id,outsider,due_on);
    raise exception 'Se permitió delegar fuera del despacho';
  exception when invalid_parameter_value then null;
  end;
  if exists(select from public.crm_task_inbox_items where id=capture_id and resolved_at is not null) then
    raise exception 'Una operación fallida quitó la captura';
  end if;

  select * into routed from public.crm_route_personal_capture(capture_id,case_id,colleague,due_on);
  if routed.case_id is distinct from case_id or routed.assigned_to is distinct from colleague
    or routed.due_on is distinct from due_on or routed.description <> 'Este mes'
    or routed.title <> 'Revisar facturación' then raise exception 'Tarea delegada incorrecta'; end if;
  if not exists (select from public.crm_task_inbox_items where id=capture_id
    and resolved_at is not null and resolved_task_id=routed.id) then
    raise exception 'La captura no salió del Inbox tras el éxito';
  end if;
  select * into retry from public.crm_route_personal_capture(capture_id,case_id,colleague,due_on);
  if retry.id is distinct from routed.id then raise exception 'El reintento duplicó la tarea'; end if;
  if not exists(select from public.crm_task_inbox_items where id=legacy and stage='weekly_review') then
    raise exception 'Se modificó el historial de capturas vinculadas';
  end if;
end $$;
rollback;
