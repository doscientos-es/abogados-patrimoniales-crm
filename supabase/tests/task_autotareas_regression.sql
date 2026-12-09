-- Run in a disposable database after applying migrations. All data rolls back.
-- Covers the Tareas/Actuaciones revision: personal tasks (autotareas),
-- routing a capture to a lead or to nobody, resolving a capture without a
-- task, the hold without next action and capped at 30 days, and the retired
-- auto-continuation in crm_complete_task.
begin;
do $$
declare
  firm uuid := gen_random_uuid(); second_firm uuid := gen_random_uuid();
  author uuid := gen_random_uuid(); colleague uuid := gen_random_uuid(); outsider uuid := gen_random_uuid();
  contact uuid := gen_random_uuid(); other_contact uuid := gen_random_uuid();
  case_id uuid; other_case_id uuid; lead_id uuid; other_lead_id uuid;
  personal public.crm_tasks; personal_no_assignee public.crm_tasks;
  routed_personal public.crm_tasks; routed_lead public.crm_tasks;
  capture_personal uuid; capture_lead uuid; capture_both uuid; capture_resolve uuid;
  capture_colleague uuid; hold_task uuid;
  complete_task public.crm_tasks; complete_task_two public.crm_tasks;
  linked_task_id uuid;
  due_on constant date := date '2026-12-15';
  seen boolean;
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[author,colleague,outsider]) actor;
  insert into public.crm_firms(id,name) values (firm,'Prueba Autotareas'),(second_firm,'Otro despacho');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(firm,author,'owner','active'),(firm,colleague,'lawyer','active'),(second_firm,outsider,'owner','active');
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name) values
    (contact, firm,'TEST-'||contact::text,'person','client','Contacto ficticio'),
    (other_contact,second_firm,'TEST-'||other_contact::text,'person','client','Otro contacto');
  insert into public.crm_cases(firm_id,primary_contact_id,title,nature)
  values(firm,contact,'Expediente propio','extrajudicial') returning id into case_id;
  insert into public.crm_opportunities(firm_id,contact_id,title,assigned_to)
  values(firm,contact,'Lead propio',author) returning id into lead_id;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  insert into public.crm_cases(firm_id,primary_contact_id,title,nature)
  values(second_firm,other_contact,'Expediente ajeno','extrajudicial') returning id into other_case_id;
  insert into public.crm_opportunities(firm_id,contact_id,title,assigned_to)
  values(second_firm,other_contact,'Lead ajeno',outsider) returning id into other_lead_id;
  perform set_config('request.jwt.claim.sub',author::text,true);

  -- Direct inserts run before switching to the authenticated role below.
  insert into public.crm_tasks(firm_id,case_id,title,assigned_to)
  values(firm,case_id,'Tarea vinculada',author) returning id into linked_task_id;
  insert into public.crm_tasks(id,firm_id,opportunity_id,title,assigned_to,is_next_action)
  values(gen_random_uuid(),firm,lead_id,'Para poner en espera',author,true) returning id into hold_task;

  -- 1. A task without case or lead is a personal task.
  personal := public.crm_create_task(firm, null, null, 'task', 'Revisar facturación', '', 'medium', null, null, colleague);
  if personal.case_id is not null or personal.opportunity_id is not null
    or personal.assigned_to is distinct from colleague then
    raise exception 'La tarea personal no se creó sin contexto';
  end if;

  -- A personal task without an assignee belongs to its creator.
  personal_no_assignee := public.crm_create_task(firm, null, null, 'task', 'Sin asignar', '', 'medium', null, null, null);
  if personal_no_assignee.assigned_to is distinct from author then
    raise exception 'La tarea personal sin responsable no quedó para quien la crea';
  end if;

  -- One context at most.
  begin
    perform public.crm_create_task(firm, case_id, lead_id, 'task', 'Dos contextos', '', 'medium', null, null, author);
    raise exception 'Se permitió una tarea con expediente y lead a la vez';
  exception when raise_exception then
    if sqlerrm <> 'Indica un único contexto para la tarea' then raise; end if;
  end;

  -- 2. Personal tasks are only visible to their creator and assignee.
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  select exists(select 1 from public.crm_tasks where id = personal.id) into seen;
  if not seen then raise exception 'El responsable no ve su tarea personal'; end if;
  select exists(select 1 from public.crm_tasks where id = personal_no_assignee.id) into seen;
  if seen then raise exception 'Un compañero vio la tarea personal de otro'; end if;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  select exists(select 1 from public.crm_tasks where id = personal.id) into seen;
  if seen then raise exception 'Otro despacho vio la tarea personal'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);
  select exists(select 1 from public.crm_tasks where id = personal.id) into seen;
  if not seen then raise exception 'El creador no ve su tarea personal'; end if;

  -- Linked tasks keep firm-wide visibility.
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  select exists(select 1 from public.crm_tasks where id = linked_task_id) into seen;
  if not seen then raise exception 'La tarea vinculada dejó de verse en el despacho'; end if;
  perform set_config('request.jwt.claim.sub',author::text,true);

  -- 3. Routing a capture to nobody creates a personal task; to a lead, a lead task.
  insert into public.crm_task_inbox_items(firm_id,user_id,capture_text,stage)
  values(firm,author,'Llamar al cliente','inbox') returning id into capture_personal;
  insert into public.crm_task_inbox_items(firm_id,user_id,capture_text,stage)
  values(firm,author,'Preparar propuesta','inbox') returning id into capture_lead;
  insert into public.crm_task_inbox_items(firm_id,user_id,capture_text,stage)
  values(firm,author,'Dos destinos','inbox') returning id into capture_both;
  insert into public.crm_task_inbox_items(firm_id,user_id,capture_text,stage)
  values(firm,author,'Para resolver','inbox') returning id into capture_resolve;

  routed_personal := public.crm_route_personal_capture(capture_personal, null, colleague, due_on, null);
  if routed_personal.case_id is not null or routed_personal.opportunity_id is not null
    or routed_personal.assigned_to is distinct from colleague
    or routed_personal.due_on is distinct from due_on then
    raise exception 'La captura enrutada sin destino no es una tarea personal';
  end if;
  if not exists(select 1 from public.crm_task_inbox_items where id = capture_personal
    and resolved_at is not null and resolved_task_id = routed_personal.id and resolved_kind = 'routed') then
    raise exception 'La captura enrutada no quedó marcada como routed';
  end if;
  if routed_personal.id is distinct from
    (public.crm_route_personal_capture(capture_personal, null, colleague, due_on, null)).id then
    raise exception 'El reintento de la ruta personal duplicó la tarea';
  end if;

  routed_lead := public.crm_route_personal_capture(capture_lead, null, colleague, due_on, lead_id);
  if routed_lead.opportunity_id is distinct from lead_id or routed_lead.case_id is not null then
    raise exception 'La captura enrutada al lead no quedó vinculada al lead';
  end if;

  begin
    perform public.crm_route_personal_capture(capture_both, case_id, colleague, due_on, lead_id);
    raise exception 'Se permitió enrutar una captura a expediente y lead a la vez';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_route_personal_capture(capture_both, null, colleague, due_on, other_lead_id);
    raise exception 'Se permitió enrutar a un lead de otro despacho';
  exception when invalid_parameter_value then null;
  end;
  if exists(select 1 from public.crm_task_inbox_items where id = capture_both and resolved_at is not null) then
    raise exception 'Una ruta fallida sacó la captura del Inbox';
  end if;

  -- 4. A capture can be resolved without becoming a task.
  perform public.crm_resolve_personal_capture(capture_resolve, 'completed');
  if not exists(select 1 from public.crm_task_inbox_items where id = capture_resolve
    and resolved_at is not null and resolved_kind = 'completed' and resolved_task_id is null) then
    raise exception 'La captura completada no quedó resuelta como completed';
  end if;
  perform public.crm_resolve_personal_capture(capture_resolve, 'discarded');
  if (select resolved_kind from public.crm_task_inbox_items where id = capture_resolve) <> 'completed' then
    raise exception 'Resolver dos veces cambió la resolución';
  end if;
  begin
    perform public.crm_resolve_personal_capture(capture_resolve, 'archived');
    raise exception 'Se aceptó una resolución desconocida';
  exception when invalid_parameter_value then null;
  end;
  insert into public.crm_task_inbox_items(firm_id,user_id,capture_text,stage)
  values(firm,author,'Captura ajena','inbox') returning id into capture_colleague;
  perform set_config('request.jwt.claim.sub',colleague::text,true);
  begin
    perform public.crm_resolve_personal_capture(capture_colleague, 'discarded');
    raise exception 'Un compañero resolvió la captura de otro';
  exception when no_data_found then null;
  end;
  perform set_config('request.jwt.claim.sub',author::text,true);

  -- 5. A hold clears the next action and caps the review date at 30 days.
  select * into personal from public.crm_put_task_on_hold(hold_task, 1, 'Esperando al cliente', now() + interval '60 days');
  if personal.is_next_action then raise exception 'La espera no quitó la siguiente acción'; end if;
  if personal.waiting_until > now() + interval '30 days' + interval '1 minute' then
    raise exception 'La fecha de revisión superó los 30 días';
  end if;

  -- 6. The old completion path no longer invents a continuation.
  if (select count(*) from pg_proc where proname = 'crm_complete_task' and pronamespace = 'public'::regnamespace) <> 1 then
    raise exception 'crm_complete_task debe quedar solo como delegada';
  end if;
  if position('crm_complete_task_with_continuation' in pg_get_functiondef('public.crm_complete_task(uuid, integer, text, text, text)'::regprocedure)) = 0 then
    raise exception 'crm_complete_task ya no delega en el contrato explícito';
  end if;
  complete_task := public.crm_create_task(firm, case_id, null, 'task', 'Siguiente acción', '', 'medium', null, null, author);
  perform public.crm_set_next_action(complete_task.id, complete_task.version, true);
  begin
    perform public.crm_complete_task(complete_task.id, complete_task.version + 1, 'Hecho', 'create_next_task');
    raise exception 'Completar pidiendo continuidad creó la continuación automática';
  exception when raise_exception then
    if sqlerrm <> 'Indica qué se hará, quién lo hará y la fecha.' then raise; end if;
  end;
  begin
    perform public.crm_complete_and_unlock(complete_task.id, complete_task.version + 1, 'Hecho', 'create_next_task');
    raise exception 'crm_complete_and_unlock creó la continuación automática';
  exception when raise_exception then
    if sqlerrm <> 'Indica qué se hará, quién lo hará y la fecha.' then raise; end if;
  end;
  select * into personal from public.crm_complete_task(complete_task.id, complete_task.version + 1, 'Hecho', 'close_without_continuity');
  if personal.status <> 'completed' then raise exception 'El cierre sin continuidad no completó la tarea'; end if;
  if exists(select 1 from public.crm_tasks where title like 'Continuación:%') then
    raise exception 'Se creó una continuación automática';
  end if;
  complete_task_two := public.crm_create_task(firm, case_id, null, 'task', 'Otra', '', 'medium', null, null, author);
  begin
    perform public.crm_set_task_status(complete_task_two.id, complete_task_two.version, 'completed');
    raise exception 'crm_set_task_status permitió completar sin el contrato explícito';
  exception when raise_exception then
    if sqlerrm <> 'Use crm_complete_task_with_continuation' then raise; end if;
  end;
end $$;
rollback;
