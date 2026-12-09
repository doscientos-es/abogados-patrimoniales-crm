begin;

create function pg_temp.reject_test_continuation() returns trigger
language plpgsql as $$
begin
  if new.title = 'Continuación ficticia con fallo' then
    raise exception 'Fallo sintético de inserción';
  end if;
  return new;
end $$;
create trigger reject_test_continuation before insert on public.crm_tasks
for each row execute function pg_temp.reject_test_continuation();

do $$
declare
  firm uuid := gen_random_uuid(); other_firm uuid := gen_random_uuid();
  author uuid := gen_random_uuid(); receiver uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid(); contact_id uuid := gen_random_uuid();
  simple public.crm_tasks; main public.crm_tasks; previous_main public.crm_tasks;
  line_task public.crm_tasks; followup public.crm_tasks; case_row public.crm_cases;
  workstream uuid;
begin
  if has_function_privilege(
    'anon', 'public.crm_complete_task_with_continuation(uuid,integer,text,text,text,text,uuid,date)', 'execute'
  ) or not has_function_privilege(
    'authenticated', 'public.crm_complete_task_with_continuation(uuid,integer,text,text,text,text,uuid,date)', 'execute'
  ) then raise exception 'La finalización requiere un usuario autenticado'; end if;

  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[author,receiver,outsider]) actor;
  insert into public.crm_firms(id,name) values (firm,'Prueba LEX'),(other_firm,'Otro despacho');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(firm,author,'owner','active'),(firm,receiver,'lawyer','active'),
        (other_firm,outsider,'owner','active');
  perform set_config('request.jwt.claim.sub',author::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name)
  values(contact_id,firm,'TEST-'||contact_id::text,'person','client','Contacto ficticio');
  insert into public.crm_cases(firm_id,primary_contact_id,title,nature,assigned_to)
  values(firm,contact_id,'Expediente ficticio','extrajudicial',author) returning * into case_row;
  insert into public.crm_case_workstreams(firm_id,case_id,title)
  values(firm,case_row.id,'Línea ficticia') returning id into workstream;

  insert into public.crm_tasks(firm_id,case_id,title,assigned_to)
  values(firm,case_row.id,'Tarea normal',author) returning * into simple;
  select * into simple from public.crm_complete_task_with_continuation(
    simple.id,simple.version,'  ',null,'normal',null,null,null
  );
  if simple.status <> 'completed' or simple.completion_result <> '' or simple.relevance <> 'normal'
    then raise exception 'Una tarea normal debe poder completarse sin resultado'; end if;

  insert into public.crm_tasks(firm_id,case_id,title,is_next_action,assigned_to)
  values(firm,case_row.id,'Siguiente acción de cabecera',true,author) returning * into main;
  previous_main := main;
  insert into public.crm_tasks(firm_id,case_id,workstream_id,title,is_next_action,assigned_to,details)
  values(firm,case_row.id,workstream,'Siguiente acción de línea',true,author,
    '{"subtasks":[{"id":"one","done":false},{"id":"two","done":true},{"id":"three","done":false,"converted_to":"child"}]}')
  returning * into line_task;

  -- Missing milestone result fails without unmarking the task.
  begin
    perform public.crm_complete_task_with_continuation(
      line_task.id,line_task.version,E' \n\t','create_next_task','milestone',
      'Presentar escrito',receiver,date '2026-12-10'
    );
    raise exception 'Se cerró un hito sin resultado';
  exception when others then
    if sqlerrm <> 'Añade el resultado de la actuación o el hito.' then raise; end if;
  end;

  -- A continuation cannot be assigned across firms or omit a date.
  begin
    perform public.crm_complete_task_with_continuation(
      line_task.id,line_task.version,'Resultado','create_next_task','activity',
      'Presentar escrito',outsider,date '2026-12-10'
    );
    raise exception 'Se asignó la tarea a otro despacho';
  exception when others then
    if sqlerrm <> 'The responsible user must be an active firm member' then raise; end if;
  end;
  begin
    perform public.crm_complete_task_with_continuation(
      line_task.id,line_task.version,'Resultado','create_next_task','activity',
      'Presentar escrito',receiver,null
    );
    raise exception 'Se generó continuidad sin fecha';
  exception when others then
    if sqlerrm <> 'Indica qué se hará, quién lo hará y la fecha.' then raise; end if;
  end;
  -- If the new insert fails, completion and its audit event roll back together.
  begin
    perform public.crm_complete_task_with_continuation(
      line_task.id,line_task.version,'Resultado','create_next_task','activity',
      'Continuación ficticia con fallo',receiver,date '2026-12-10'
    );
    raise exception 'No falló la inserción de prueba';
  exception when others then
    if sqlerrm <> 'Fallo sintético de inserción' then raise; end if;
  end;
  if not exists(
    select from public.crm_tasks where id=line_task.id and status='pending' and is_next_action
  ) or exists(select from public.crm_task_events where task_id=line_task.id and event_type='completed')
  then raise exception 'Un rechazo no puede cerrar la tarea ni escribir el evento'; end if;

  select * into line_task from public.crm_complete_task_with_continuation(
    line_task.id,line_task.version,'Resultado','create_next_task_with_subtasks','milestone',
    ' Presentar escrito ',receiver,date '2026-12-10'
  );
  select * into strict followup from public.crm_tasks where parent_task_id=line_task.id;
  if line_task.status <> 'completed' or line_task.relevance <> 'milestone'
    or line_task.is_next_action or followup.title <> 'Presentar escrito'
    or followup.assigned_to is distinct from receiver
    or followup.due_on is distinct from date '2026-12-10'
    or followup.due_at is distinct from timestamptz '2026-12-10 08:00:00+00'
    or followup.workstream_id is distinct from workstream
    or followup.case_id is distinct from case_row.id
    or not followup.is_next_action
    or jsonb_array_length(followup.details -> 'subtasks') <> 1
    or followup.details #>> '{subtasks,0,origin_subtask_id}' is distinct from 'one'
    or jsonb_array_length(line_task.details -> 'subtasks') <> 3
  then raise exception 'La acción sucesora no respeta datos, subtareas o alcance de la línea'; end if;

  if not exists(select from public.crm_tasks where id=main.id and is_next_action)
  then raise exception 'Se perdió la siguiente acción de cabecera al completar una línea'; end if;
  select * into main from public.crm_complete_task_with_continuation(
    main.id,main.version,'','close_without_continuity','normal',null,null,null
  );
  if main.status <> 'completed' or main.is_next_action
    or exists(select from public.crm_tasks where parent_task_id=main.id)
  then raise exception 'Cerrar sin continuidad no debe crear otra tarea'; end if;
  begin
    perform public.crm_complete_task_with_continuation(
      main.id,previous_main.version,'','close_without_continuity','normal',null,null,null
    );
    raise exception 'Se repitió un cierre con versión obsoleta';
  exception when serialization_failure then null;
  end;
end $$;

set constraints all immediate;
rollback;
