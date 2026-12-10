-- NULL enables cross-domain verified staff without replaying appointments that have ended.
-- The old explicit-domain behavior remains available while the Edge worker rolls out.
create or replace function public.crm_claim_google_calendar_jobs(target_firm uuid, staff_domain text)
returns table (
  id uuid, active boolean, starts_at timestamptz, ends_at timestamptz,
  revision integer, lease_id uuid, emails text[], staff_count integer
)
language sql security definer set search_path = ''
as $$
  with ready as (
    select job.id
    from public.crm_google_calendar_jobs job
    where job.firm_id = target_firm and job.next_attempt_at <= now()
      and (staff_domain is not null or not job.active or job.ends_at > now())
      and (job.lease_until is null or job.lease_until <= now())
    order by job.next_attempt_at, job.id
    limit 5 for update skip locked
  ), claimed as (
    update public.crm_google_calendar_jobs job
    set lease_id = gen_random_uuid(), lease_until = now() + interval '3 minutes'
    from ready where job.id = ready.id
    returning job.*
  )
  select job.id, job.active, job.starts_at, job.ends_at, job.revision, job.lease_id,
    array(select distinct lower(account.email)
      from public.crm_firm_members member join auth.users account on account.id = member.user_id
      where job.active and member.firm_id = job.firm_id and member.status = 'active'
        and member.user_id::text = any(job.staff_ids) and account.email_confirmed_at is not null
        and account.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        and (staff_domain is null or lower(split_part(account.email, '@', 2)) = lower(staff_domain))
      order by lower(account.email)), cardinality(job.staff_ids)
  from claimed job;
$$;

revoke all on function public.crm_claim_google_calendar_jobs(uuid, text) from public, anon, authenticated;
grant execute on function public.crm_claim_google_calendar_jobs(uuid, text) to service_role;

-- Exclude expired active appointments from dispatch and status without rewriting history.
create or replace function public.crm_dispatch_google_calendar_sync()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  worker_url text;
  worker_secret text;
  invocation_token text;
begin
  delete from public.crm_google_calendar_invocations where expires_at <= now();
  if not exists (
    select 1
    from public.crm_google_calendar_jobs as job
    where job.next_attempt_at <= now()
      and (not job.active or job.ends_at > now())
      and (job.lease_until is null or job.lease_until <= now())
  ) then
    return;
  end if;

  select max(decrypted_secret) filter (where name = 'crm_google_calendar_worker_url'),
         max(decrypted_secret) filter (where name = 'crm_google_calendar_worker_secret')
    into worker_url, worker_secret
    from vault.decrypted_secrets
    where name in ('crm_google_calendar_worker_url', 'crm_google_calendar_worker_secret');
  if worker_url is null or coalesce(length(worker_secret), 0) < 32 then
    return;
  end if;

  invocation_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.crm_google_calendar_invocations (token_hash, expires_at)
  values (extensions.hmac(invocation_token, worker_secret, 'sha256'), now() + interval '2 minutes');
  perform net.http_post(
    url := worker_url,
    headers := jsonb_build_object('x-crm-calendar-token', invocation_token),
    timeout_milliseconds := 90000
  );
end;
$function$;

create or replace function public.crm_google_calendar_sync_status(target_firm uuid)
returns table (enabled boolean, pending bigint, failed bigint)
language sql security definer set search_path = ''
as $$
  select exists (select 1 from cron.job
      where jobname = 'crm-google-calendar-sync' and username = current_user and active)
    and (select count(distinct name) = 2 from vault.secrets
      where name in ('crm_google_calendar_worker_url', 'crm_google_calendar_worker_secret')),
    count(*) filter (where next_attempt_at is not null),
    count(*) filter (where last_error is not null)
  from public.crm_google_calendar_jobs
  where firm_id = target_firm and (not active or ends_at > now());
$$;
