-- Run on an isolated database. Queue inserts can trigger dispatch in a live project.
begin;
do $$
declare
  firm uuid := gen_random_uuid();
  other_firm uuid := gen_random_uuid();
  future_job uuid := gen_random_uuid();
  cancelled_job uuid := gen_random_uuid();
  people uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
                         gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  assigned text[];
  claimed text[];
begin
  if has_function_privilege('authenticated', 'public.crm_claim_google_calendar_jobs(uuid, text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.crm_claim_google_calendar_jobs(uuid, text)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.crm_claim_google_calendar_jobs(uuid, text)', 'EXECUTE') then
    raise exception 'Only the backend may claim calendar jobs';
  end if;
  insert into auth.users (id, email, email_confirmed_at) values
    (people[1], 'staff@firm.example', now()), (people[2], 'STAFF@other.example', now()),
    (people[3], 'unverified@other.example', null), (people[4], 'disabled@other.example', now()),
    (people[5], 'different-firm@other.example', now()), (people[6], 'unassigned@other.example', now());
  insert into public.crm_firms (id, name) values (firm, 'Test firm'), (other_firm, 'Other test firm');
  insert into public.crm_profiles (id) select unnest(people) on conflict (id) do nothing;
  insert into public.crm_firm_members (firm_id, user_id, status) values
    (firm, people[1], 'active'), (firm, people[2], 'active'),
    (firm, people[3], 'active'), (firm, people[4], 'disabled'),
    (other_firm, people[5], 'active'), (firm, people[6], 'active');
  assigned := array(select unnest(people[1:5])::text);
  insert into public.crm_google_calendar_jobs (id, firm_id, task_id, active, starts_at, ends_at, staff_ids)
  values
    (future_job, firm, gen_random_uuid(), true, now() + interval '1 day', now() + interval '25 hours', assigned),
    (gen_random_uuid(), firm, gen_random_uuid(), true, now() - interval '1 day', now() - interval '23 hours', assigned),
    (cancelled_job, firm, gen_random_uuid(), false, now() + interval '2 days', now() + interval '49 hours', assigned),
    (gen_random_uuid(), other_firm, gen_random_uuid(), true, now(), now() + interval '1 hour', assigned);
  if (select pending from public.crm_google_calendar_sync_status(firm)) <> 2 then
    raise exception 'Expired active meetings should not appear as pending';
  end if;
  create temp table calendar_claim_result on commit drop as
    select * from public.crm_claim_google_calendar_jobs(firm, null);
  if (select count(*) from calendar_claim_result) <> 2 then
    raise exception 'Do not claim past active bookings or other firms; still claim cancellations';
  end if;
  select emails into strict claimed from calendar_claim_result where id = future_job;
  if claimed is distinct from array['staff@firm.example', 'staff@other.example'] then
    raise exception 'Invite only assigned, active and verified staff of this firm, across domains';
  end if;
  select emails into strict claimed from calendar_claim_result where id = cancelled_job;
  if claimed is distinct from '{}'::text[] then
    raise exception 'Do not add guests to cancellations';
  end if;
end;
$$;
rollback;
