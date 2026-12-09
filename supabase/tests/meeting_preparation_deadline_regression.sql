-- Run after all migrations using a database-administrator connection to a local
-- disposable database. No notifications are sent; fixtures roll back.
begin;

do $$
declare
  actor uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  matter uuid := gen_random_uuid();
  meeting public.crm_tasks;
  details jsonb;
  preparation_due timestamptz := '2026-12-10 15:00:00+01';
  booked_start timestamptz := '2026-12-11 12:00:00+01';
begin
  insert into auth.users(id, email) values (actor, actor::text || '@test.invalid');
  insert into public.crm_firms(id, name) values (firm, 'Meeting deadline regression');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
    values (firm, actor, 'owner', 'active');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', actor::text, true);
  insert into public.crm_contacts(id, firm_id, nature, relationship, display_name)
    values (contact, firm, 'person', 'lead', 'Fictional client');
  insert into public.crm_cases(id, firm_id, primary_contact_id, title, nature, assigned_to)
    values (matter, firm, contact, 'Fictional case', 'extrajudicial', actor);

  details := jsonb_build_object(
    'specialType', 'meeting', 'status', 'preparation', 'startsAt', '', 'endsAt', '',
    'attendeeUserIds', jsonb_build_array(actor), 'mode', 'phone', 'subject', 'Fictional meeting'
  );

  meeting := public.crm_create_task(
    firm, matter, null, 'event', 'Preparar reunión', '', 'medium',
    preparation_due, null, actor, new_meeting_details => details
  );
  if meeting.due_at is distinct from preparation_due then
    raise exception 'Creating a preparation task must store its deadline';
  end if;

  meeting := public.crm_update_special_meeting(
    meeting.id, meeting.version, details || jsonb_build_object('subject', 'Updated fictional meeting')
  );
  if meeting.due_at is distinct from preparation_due
    or meeting.due_on is distinct from (preparation_due at time zone 'Europe/Madrid')::date
    or meeting.meeting_details ->> 'status' is distinct from 'preparation'
    or nullif(meeting.meeting_details ->> 'startsAt', '') is not null
    or exists (select 1 from public.crm_google_calendar_jobs where task_id = meeting.id and active) then
    raise exception 'Editing a preparation task must retain its internal deadline without booking an appointment';
  end if;

  details := meeting.meeting_details || jsonb_build_object(
    'status', 'scheduled', 'startsAt', booked_start, 'endsAt', booked_start + interval '30 minutes'
  );
  meeting := public.crm_update_special_meeting(meeting.id, meeting.version, details);
  if meeting.due_at is distinct from booked_start then
    raise exception 'Booking must use the appointment start rather than the preparation deadline';
  end if;

  details := meeting.meeting_details || jsonb_build_object(
    'status', 'preparation', 'startsAt', '', 'endsAt', '',
    'rescheduleHistory', jsonb_build_array(jsonb_build_object('reason', 'The fictional client requested a change'))
  );
  meeting := public.crm_update_special_meeting(meeting.id, meeting.version, details);
  if meeting.due_at is not null or meeting.due_on is not null
    or exists (select 1 from public.crm_google_calendar_jobs where task_id = meeting.id and active) then
    raise exception 'Withdrawing a booking must not turn its start into a preparation deadline';
  end if;
end;
$$;

rollback;
