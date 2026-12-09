-- Scheduling fallback only. Immediate post-commit dispatch via the existing
-- queue triggers is unchanged. Do not schedule or re-enable missing jobs.
do $migration$
declare
  calendar_job_id bigint;
begin
  if to_regclass('cron.job') is null then
    return;
  end if;

  select jobid into calendar_job_id
  from cron.job
  where jobname = 'crm-google-calendar-sync'
    and username = current_user
    and command = 'select public.crm_dispatch_google_calendar_sync();';

  if calendar_job_id is not null then
    perform cron.alter_job(calendar_job_id, schedule := '*/15 * * * *');
  end if;
end
$migration$;