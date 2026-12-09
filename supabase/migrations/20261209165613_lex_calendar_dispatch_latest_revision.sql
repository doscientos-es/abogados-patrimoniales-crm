-- When a newer revision arrived while this job was leased, its immediate
-- dispatch may have found no claimable job. After releasing the valid lease,
-- hand off only that newer revision; never kick ordinary failed retries here.
create or replace function public.crm_finish_google_calendar_job(
  job_id uuid, expected_lease uuid, processed_revision integer, error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  redispatch boolean;
begin
  update public.crm_google_calendar_jobs job
  set lease_id = null, lease_until = null,
      attempts = case when job.revision <> processed_revision then job.attempts
        when error_code is null then 0 else job.attempts + 1 end,
      next_attempt_at = case when job.revision <> processed_revision then job.next_attempt_at
        when error_code is null then null
        else now() + make_interval(secs => least(3600, 30 * (2 ^ least(job.attempts, 7)))) end,
      last_error = case when job.revision <> processed_revision then job.last_error else error_code end,
      synced_at = case when job.revision = processed_revision and error_code is null then now() else job.synced_at end
  where job.id = job_id and job.lease_id = expected_lease
  returning job.revision <> processed_revision and job.next_attempt_at <= now() into redispatch;

  if redispatch then
    begin
      perform public.crm_dispatch_google_calendar_sync();
    exception when others then
      raise warning 'Google Calendar redispatch failed; the latest revision remains queued';
    end;
  end if;
end;
$function$;