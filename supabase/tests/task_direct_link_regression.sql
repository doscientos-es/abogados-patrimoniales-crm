-- Disposable DB only; verifies both contexts without data external to this transaction.
begin;

do $$
declare
  actor uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  own_firm uuid := gen_random_uuid();
  other_firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  onboarding_contact uuid := gen_random_uuid();
  other_contact uuid := gen_random_uuid();
  onboarding uuid := gen_random_uuid();
  other_onboarding uuid := gen_random_uuid();
  lead uuid := gen_random_uuid();
  created_contact_task public.crm_tasks;
  created_onboarding_task public.crm_tasks;
  successor public.crm_tasks;
  completed public.crm_tasks;
  due timestamptz := '2030-01-08 09:00:00+01';
begin
  insert into auth.users(id, email) values
    (actor, actor::text || '@test.invalid'), (outsider, outsider::text || '@test.invalid');
  insert into public.crm_firms(id, name) values (own_firm, 'Own firm'), (other_firm, 'Other firm');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
  values (own_firm, actor, 'paralegal', 'active'), (other_firm, outsider, 'lawyer', 'active');
  perform set_config('request.jwt.claim.sub', actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);

  insert into public.crm_contacts(id, firm_id, nature, relationship, display_name) values
    (contact, own_firm, 'person', 'lead', 'Direct contact without lead'),
    (onboarding_contact, own_firm, 'person', 'lead', 'Onboarding contact'),
    (other_contact, other_firm, 'person', 'lead', 'Other firm');
  insert into public.crm_opportunities(id, firm_id, contact_id, title)
  values (lead, own_firm, onboarding_contact, 'Existing lead');
  insert into public.crm_onboardings(id, firm_id, contact_id, reference, matter_title, phase, phase_changed_on)
  values
    (onboarding, own_firm, onboarding_contact, 'ONB-TASK-OWN', 'No lead onboarding', 'proforma', current_date),
    (other_onboarding, other_firm, other_contact, 'ONB-TASK-OTHER', 'Other firm onboarding', 'proforma', current_date);

  created_contact_task := public.crm_create_linked_task(
    own_firm, contact, null, 'task', 'Contact task', '', 'medium', due, null, actor
  );
  created_onboarding_task := public.crm_create_linked_task(
    own_firm, null, onboarding, 'reminder', 'Onboarding reminder', '', 'medium', due, null, actor
  );
  if created_contact_task.contact_id is distinct from contact or created_contact_task.case_id is not null
    or created_contact_task.opportunity_id is not null or created_contact_task.onboarding_id is not null
    or created_onboarding_task.onboarding_id is distinct from onboarding or created_onboarding_task.contact_id is not null
    or created_onboarding_task.case_id is not null or created_onboarding_task.opportunity_id is not null then
    raise exception 'Direct tasks must persist exactly their real record context';
  end if;
  if exists (
    select 1 from public.crm_task_inbox_items
    where task_id in (created_contact_task.id, created_onboarding_task.id)
  ) then raise exception 'Linked self-assignments must not create personal captures'; end if;

  begin
    perform public.crm_create_linked_task(
      own_firm, other_contact, null, 'task', 'Other firm task', '', 'medium', due, null, actor
    );
    raise exception 'Foreign contact unexpectedly accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, null, other_onboarding, 'task', 'Other firm task', '', 'medium', due, null, actor
    );
    raise exception 'Foreign onboarding unexpectedly accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, contact, onboarding, 'task', 'Ambiguous task', '', 'medium', due, null, actor
    );
    raise exception 'Two direct contexts unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, contact, null, 'task', 'Undated task', '', 'medium', null, null, actor
    );
    raise exception 'A date is required on first creation';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, contact, null, 'deadline', 'Illegal context', '', 'medium', due, null, actor
    );
    raise exception 'A legal deadline cannot be registered on a direct contact task';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, contact, null, 'event', 'Meeting', '', 'medium', due, null, actor,
      new_meeting_details => '{"specialType":"meeting"}'::jsonb
    );
    raise exception 'Direct special meeting unexpectedly accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'Crea la reunión desde un expediente o una oportunidad' then raise; end if;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, contact, null, 'task', 'Wrong assignee', '', 'medium', due, null, outsider
    );
    raise exception 'Foreign assignee unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'The responsible user must be an active firm member' then raise; end if;
  end;
  begin
    perform public.crm_create_linked_task(
      own_firm, contact, null, 'task', 'Wrong parent', '', 'medium', due, null, actor,
      new_parent_task_id => created_onboarding_task.id
    );
    raise exception 'Cross-context parent unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'La tarea anterior debe pertenecer a la misma ficha' then raise; end if;
  end;
  begin
    delete from public.crm_contacts where id = contact;
    raise exception 'Linked contact unexpectedly detached by deletion';
  exception when foreign_key_violation or restrict_violation then null;
  end;
  begin
    delete from public.crm_onboardings where id = onboarding;
    raise exception 'Linked onboarding unexpectedly detached by deletion';
  exception when foreign_key_violation or restrict_violation then null;
  end;

  successor := public.crm_add_next_task(created_contact_task.id, 'Follow-up', new_due_days => 2);
  if successor.contact_id is distinct from contact or successor.parent_task_id is distinct from created_contact_task.id
    or successor.status <> 'waiting' or successor.due_at is not null then
    raise exception 'A relative phase must inherit the contact and wait for its parent';
  end if;
  completed := public.crm_complete_task_with_continuation(
    created_contact_task.id, created_contact_task.version, '', null, 'normal', null, null, null
  );
  if completed.status <> 'completed' or not exists (
    select 1 from public.crm_tasks where id = successor.id and status = 'pending'
      and contact_id = contact and due_at is not null and not is_next_action
  ) then raise exception 'Normal completion must release the same-contact phase with a date'; end if;

  successor := public.crm_add_next_task(created_onboarding_task.id, 'Fixed follow-up', new_due_at => due);
  if successor.onboarding_id is distinct from onboarding
    or successor.parent_task_id is distinct from created_onboarding_task.id then
    raise exception 'A fixed phase must inherit the onboarding context';
  end if;
  if not exists (
    select 1 from public.crm_create_task(
      own_firm, null, lead, 'task', 'Existing API', '', 'medium', due, null, actor
    ) as legacy where legacy.opportunity_id = lead and legacy.onboarding_id is null
  ) then raise exception 'The existing create contract must stay stable'; end if;

  if has_function_privilege(
    'anon',
    'public.crm_create_linked_task(uuid,uuid,uuid,text,text,text,public.crm_priority,timestamptz,timestamptz,uuid,text,text,uuid,jsonb,boolean)',
    'EXECUTE'
  ) or has_function_privilege(
    'authenticated',
    'public.crm_insert_linked_task(uuid,uuid,uuid,text,text,text,public.crm_priority,timestamptz,timestamptz,uuid,text,uuid,jsonb,boolean)',
    'EXECUTE'
  ) then raise exception 'Link creation privileges were widened unexpectedly'; end if;

  perform set_config('lex_direct_link_fixture.task', created_contact_task.id::text, true);
  perform set_config('lex_direct_link_fixture.outsider', outsider::text, true);
end;
$$;

set local role authenticated;
do $$
declare task_id uuid := current_setting('lex_direct_link_fixture.task')::uuid;
  outsider uuid := current_setting('lex_direct_link_fixture.outsider')::uuid;
begin
  if not exists (select 1 from public.crm_tasks where id = task_id) then
    raise exception 'A member should see its firm task';
  end if;
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.crm_tasks where id = task_id) then
    raise exception 'A different firm must not see the linked task';
  end if;
end;
$$;
reset role;

rollback;
