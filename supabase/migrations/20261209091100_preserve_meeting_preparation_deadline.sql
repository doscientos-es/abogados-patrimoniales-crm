-- A task to prepare a meeting may have an internal deadline without a booked
-- appointment. Keep that deadline on edits to a meeting still in preparation.
-- Retain existing booking, invitation and transition logic untouched.
do $$
declare
  definition text;
  previous_due_block constant text := $before$
      due_at = case when next_status in ('scheduled', 'in_progress', 'finished')
        then (new_meeting_details ->> 'startsAt')::timestamptz else null end,
      due_on = case when next_status in ('scheduled', 'in_progress', 'finished')
        then (new_meeting_details ->> 'startsAt')::timestamptz at time zone 'Europe/Madrid' else null end
$before$;
  preparation_due_block constant text := $after$
      due_at = case when next_status in ('scheduled', 'in_progress', 'finished')
        then (new_meeting_details ->> 'startsAt')::timestamptz
        when current_status = 'preparation' and next_status = 'preparation' then current_task.due_at
        else null end,
      due_on = case when next_status in ('scheduled', 'in_progress', 'finished')
        then (new_meeting_details ->> 'startsAt')::timestamptz at time zone 'Europe/Madrid'
        when current_status = 'preparation' and next_status = 'preparation' then current_task.due_on
        else null end
$after$;
begin
  select pg_get_functiondef(
    'public.crm_update_special_meeting(uuid,integer,jsonb)'::regprocedure
  ) into definition;
  if position(previous_due_block in definition) = 0 then
    raise exception 'Apply the meeting confirmation workflow before preserving preparation deadlines';
  end if;
  execute replace(definition, previous_due_block, preparation_due_block);
end;
$$;

notify pgrst, 'reload schema';
