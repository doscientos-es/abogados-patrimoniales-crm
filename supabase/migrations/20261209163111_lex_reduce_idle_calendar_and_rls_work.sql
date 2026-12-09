-- Keep the one-minute retry and immediate post-commit dispatch. Avoid
-- consulting Vault and invoking the Edge worker when no job can be claimed.
set local lock_timeout = '2s';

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

-- Same access predicates, roles and commands. The user ID is row-independent.
alter policy crm_document_naming_rules_manage on public.crm_document_naming_rules
using (exists (
  select 1 from public.crm_firm_members m
  where m.firm_id = crm_document_naming_rules.firm_id
    and m.user_id = (select auth.uid())
    and m.status = 'active' and m.role in ('owner', 'admin')
))
with check (exists (
  select 1 from public.crm_firm_members m
  where m.firm_id = crm_document_naming_rules.firm_id
    and m.user_id = (select auth.uid())
    and m.status = 'active' and m.role in ('owner', 'admin')
));

alter policy crm_document_types_insert on public.crm_document_types
with check (exists (
  select 1 from public.crm_firm_members m
  where m.firm_id = crm_document_types.firm_id
    and m.user_id = (select auth.uid())
    and m.status = 'active' and m.role in ('owner', 'admin')
));

alter policy crm_document_types_update on public.crm_document_types
using (exists (
  select 1 from public.crm_firm_members m
  where m.firm_id = crm_document_types.firm_id
    and m.user_id = (select auth.uid())
    and m.status = 'active' and m.role in ('owner', 'admin')
))
with check (exists (
  select 1 from public.crm_firm_members m
  where m.firm_id = crm_document_types.firm_id
    and m.user_id = (select auth.uid())
    and m.status = 'active' and m.role in ('owner', 'admin')
));