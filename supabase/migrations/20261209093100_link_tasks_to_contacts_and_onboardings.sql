-- Keep legacy case, lead and line scopes unchanged. Direct contexts are typed
-- links, not a parent ID inferred from text or copied from a lead.
alter table public.crm_onboardings
  add constraint crm_onboardings_firm_id_id_key unique (firm_id, id);

alter table public.crm_tasks
  add column contact_id uuid,
  add column onboarding_id uuid,
  add constraint crm_tasks_contact_fk foreign key (firm_id, contact_id)
    references public.crm_contacts(firm_id, id) on delete restrict,
  add constraint crm_tasks_onboarding_fk foreign key (firm_id, onboarding_id)
    references public.crm_onboardings(firm_id, id) on delete restrict,
  drop constraint crm_tasks_context_check,
  add constraint crm_tasks_context_check check (
    (
      contact_id is null and onboarding_id is null
      and (case_id is not null or opportunity_id is not null)
    ) or (
      num_nonnulls(contact_id, onboarding_id) = 1
      and case_id is null and opportunity_id is null and workstream_id is null
      and kind <> 'deadline' and not is_next_action
    )
  );

create index crm_tasks_direct_contact_idx on public.crm_tasks(firm_id, contact_id, status)
  where contact_id is not null;
create index crm_tasks_direct_onboarding_idx on public.crm_tasks(firm_id, onboarding_id, status)
  where onboarding_id is not null;

-- Preserve the source of a direct task; never let a converted checklist entry
-- retarget a direct task or attach it to a task from a different context.
create function public.crm_guard_direct_task_parent()
returns trigger language plpgsql set search_path = '' as $$
declare parent public.crm_tasks;
begin
  if tg_op = 'UPDATE' then
    if row(new.contact_id, new.onboarding_id) is distinct from row(old.contact_id, old.onboarding_id) then
      raise exception 'La ficha vinculada a esta tarea no se puede cambiar';
    end if;
  end if;
  if new.parent_task_id is not null then
    select * into parent from public.crm_tasks where id = new.parent_task_id;
    if num_nonnulls(new.contact_id, new.onboarding_id, parent.contact_id, parent.onboarding_id) > 0
      and (
        parent.id is null or parent.firm_id is distinct from new.firm_id
        or row(parent.contact_id, parent.onboarding_id) is distinct from row(new.contact_id, new.onboarding_id)
      ) then
      raise exception 'La tarea anterior debe pertenecer a la misma ficha';
    end if;
  end if;
  return new;
end;
$$;

create trigger crm_tasks_guard_direct_parent
before insert or update of contact_id, onboarding_id, parent_task_id on public.crm_tasks
for each row execute function public.crm_guard_direct_task_parent();

-- Existing task SELECT policies and the selected entity policies both allow
-- active members of that firm. Definer functions still check membership and the
-- exact selected entity; composite FKs backstop privileged writes.
create function public.crm_insert_linked_task(
  target_firm_id uuid,
  target_contact_id uuid,
  target_onboarding_id uuid,
  new_kind text,
  new_title text,
  new_description text,
  new_priority public.crm_priority,
  new_due_at timestamptz,
  new_reminder_at timestamptz,
  new_assigned_to uuid,
  initial_message text,
  new_parent_task_id uuid,
  new_meeting_details jsonb,
  new_critical boolean
)
returns public.crm_tasks
language plpgsql
security invoker
set search_path = ''
as $$
declare created_task public.crm_tasks;
begin
  if auth.uid() is null or not public.crm_is_firm_member(target_firm_id) then
    raise exception 'No tienes acceso a esta ficha' using errcode = '42501';
  end if;
  if num_nonnulls(target_contact_id, target_onboarding_id) <> 1 then
    raise exception 'Selecciona un contacto o un onboarding' using errcode = '22023';
  end if;
  if target_contact_id is not null and not exists (
    select 1 from public.crm_contacts where id = target_contact_id and firm_id = target_firm_id
  ) then raise exception 'No tienes acceso a esta ficha' using errcode = '42501'; end if;
  if target_onboarding_id is not null and not exists (
    select 1 from public.crm_onboardings where id = target_onboarding_id and firm_id = target_firm_id
  ) then raise exception 'No tienes acceso a esta ficha' using errcode = '42501'; end if;
  if new_kind is null or new_kind not in ('task', 'reminder', 'event') then
    raise exception 'Los plazos se registran en un expediente' using errcode = '22023';
  end if;
  if coalesce(char_length(btrim(new_title)), 0) not between 1 and 240 then
    raise exception 'Indica un título de entre 1 y 240 caracteres' using errcode = '22023';
  end if;
  if new_assigned_to is null then raise exception 'Indica quién hará la tarea' using errcode = '22023'; end if;
  perform public.crm_assert_active_task_assignee(target_firm_id, new_assigned_to);
  if jsonb_typeof(coalesce(new_meeting_details, '{}'::jsonb)) <> 'object' then
    raise exception 'Los datos del evento deben ser un objeto' using errcode = '22023';
  end if;

  if new_meeting_details ->> 'specialType' = 'meeting' then
    raise exception 'Crea la reunión desde un expediente o una oportunidad' using errcode = '22023';
  end if;

  insert into public.crm_tasks (
    firm_id, contact_id, onboarding_id, kind, title, description, priority, due_at, due_on,
    reminder_at, assigned_to, validation_status, critical, parent_task_id, meeting_details
  ) values (
    target_firm_id, target_contact_id, target_onboarding_id, new_kind, btrim(new_title),
    coalesce(new_description, ''), coalesce(new_priority, 'medium'), new_due_at,
    new_due_at at time zone 'Europe/Madrid', new_reminder_at, new_assigned_to, 'not_required',
    coalesce(new_critical, false), new_parent_task_id, coalesce(new_meeting_details, '{}'::jsonb)
  ) returning * into created_task;
  if nullif(btrim(initial_message), '') is not null then
    insert into public.crm_task_messages(firm_id, task_id, author_id, body, message_type)
    values (created_task.firm_id, created_task.id, auth.uid(), btrim(initial_message), 'initial_assignment');
  end if;
  insert into public.crm_task_events(firm_id, task_id, event_type, payload)
  values (created_task.firm_id, created_task.id, 'created', jsonb_build_object('status', created_task.status));
  return created_task;
end;
$$;

create function public.crm_create_linked_task(
  target_firm_id uuid,
  target_contact_id uuid,
  target_onboarding_id uuid,
  new_kind text,
  new_title text,
  new_description text,
  new_priority public.crm_priority,
  new_due_at timestamptz,
  new_reminder_at timestamptz,
  new_assigned_to uuid,
  new_deadline_class text default null,
  initial_message text default null,
  new_parent_task_id uuid default null,
  new_meeting_details jsonb default '{}'::jsonb,
  new_critical boolean default false
)
returns public.crm_tasks
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new_due_at is null or not isfinite(new_due_at) then
    raise exception 'Indica la fecha de la tarea' using errcode = '22023';
  end if;
  if new_deadline_class is not null then
    raise exception 'Los plazos se registran en un expediente' using errcode = '22023';
  end if;
  return public.crm_insert_linked_task(
    target_firm_id, target_contact_id, target_onboarding_id, new_kind, new_title,
    new_description, new_priority, new_due_at, new_reminder_at, new_assigned_to,
    initial_message, new_parent_task_id, new_meeting_details, new_critical
  );
end;
$$;

revoke all on function public.crm_insert_linked_task(
  uuid, uuid, uuid, text, text, text, public.crm_priority, timestamptz, timestamptz,
  uuid, text, uuid, jsonb, boolean
) from public, anon, authenticated;
revoke all on function public.crm_create_linked_task(
  uuid, uuid, uuid, text, text, text, public.crm_priority, timestamptz, timestamptz,
  uuid, text, text, uuid, jsonb, boolean
) from public, anon, authenticated;
grant execute on function public.crm_create_linked_task(
  uuid, uuid, uuid, text, text, text, public.crm_priority, timestamptz, timestamptz,
  uuid, text, text, uuid, jsonb, boolean
) to authenticated;

create or replace function public.crm_add_next_task(
  target_task_id uuid,
  new_title text,
  new_description text default '',
  new_priority public.crm_priority default 'medium',
  new_assigned_to uuid default null,
  new_due_at timestamptz default null,
  new_due_days integer default null,
  new_due_time text default null,
  initial_message text default null
)
returns public.crm_tasks language plpgsql security definer set search_path = public as $$
declare
  base_task public.crm_tasks;
  tail_task_id uuid;
  tail_completed boolean;
  created_task public.crm_tasks;
begin
  select * into base_task from public.crm_tasks where id = target_task_id;
  if not found then raise exception 'Task not found'; end if;
  perform public.crm_assert_task_member(base_task);
  if not public.crm_task_actor_can_manage(base_task) then raise exception 'Forbidden'; end if;
  if new_due_days is not null and (new_due_days < 1 or new_due_days > 365) then
    raise exception 'Days after the previous phase must be between 1 and 365';
  end if;
  if new_due_time is not null and new_due_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Invalid due time';
  end if;

  with recursive chain(id, depth, created_at) as (
    select base_task.id, 0, base_task.created_at
    union
    select successor.id, chain.depth + 1, successor.created_at
    from chain
    join public.crm_task_dependencies dependency on dependency.predecessor_task_id = chain.id
    join public.crm_tasks successor on successor.id = dependency.successor_task_id
    where successor.status <> 'cancelled' and chain.depth < 100
      and successor.contact_id is not distinct from base_task.contact_id
      and successor.onboarding_id is not distinct from base_task.onboarding_id
  )
  select id into tail_task_id from chain order by depth desc, created_at desc limit 1;
  select status = 'completed' into tail_completed from public.crm_tasks where id = tail_task_id;
  if tail_completed and new_due_days is not null then
    new_due_at := (((now() at time zone 'Europe/Madrid')::date + new_due_days)
      + coalesce(new_due_time, '18:00')::time) at time zone 'Europe/Madrid';
    new_due_days := null;
  end if;

  if base_task.contact_id is not null or base_task.onboarding_id is not null then
    if new_due_at is not null and not isfinite(new_due_at) then
      raise exception 'Indica una fecha válida para la siguiente fase' using errcode = '22023';
    end if;
    created_task := public.crm_insert_linked_task(
      base_task.firm_id, base_task.contact_id, base_task.onboarding_id, 'task',
      new_title, new_description, new_priority,
      case when new_due_days is null then coalesce(new_due_at, base_task.due_at, now()) end,
      null, coalesce(new_assigned_to, base_task.assigned_to, auth.uid()),
      initial_message, tail_task_id, '{}'::jsonb, false
    );
  else
    created_task := public.crm_create_task(
      target_firm_id => base_task.firm_id,
      target_case_id => base_task.case_id,
      target_opportunity_id => base_task.opportunity_id,
      new_kind => 'task',
      new_title => new_title,
      new_description => new_description,
      new_priority => new_priority,
      new_due_at => case when new_due_days is null then new_due_at end,
      new_reminder_at => null,
      new_assigned_to => new_assigned_to,
      initial_message => initial_message,
      new_workstream_id => base_task.workstream_id
    );
  end if;

  if new_due_days is not null then
    update public.crm_tasks
    set details = details || jsonb_build_object(
      'chain', jsonb_build_object('due_days', new_due_days, 'due_time', coalesce(new_due_time, '18:00'))
    )
    where id = created_task.id
    returning * into created_task;
  end if;

  perform public.crm_create_task_dependency(tail_task_id, created_task.id);
  select * into created_task from public.crm_tasks where id = created_task.id;
  return created_task;
end;
$$;

notify pgrst, 'reload schema';
