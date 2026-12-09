-- Release gate (Nuestro): deploy the frontend without Postgres Changes
-- subscriptions first. Old open tabs should reload before relying on live
-- board updates, but retain their existing notification polling meanwhile.
set local lock_timeout = '2s';

do $migration$
declare
  published_tables text;
begin
  -- Only remove tables previously used by the built-in CRM UI. Do not
  -- disable Realtime globally or alter any other schemas/publications.
  select string_agg(format('%I.%I', schemaname, tablename), ', ' order by tablename)
  into published_tables
  from pg_catalog.pg_publication_tables
  where pubname = 'supabase_realtime'
    and schemaname = 'public'
    and tablename in ('crm_notifications', 'crm_opportunities', 'crm_onboardings', 'crm_cases')
    and exists (
      select 1 from pg_catalog.pg_publication
      where pubname = 'supabase_realtime' and not puballtables
    );

  if published_tables is not null then
    execute 'alter publication supabase_realtime drop table ' || published_tables;
  end if;
end
$migration$;