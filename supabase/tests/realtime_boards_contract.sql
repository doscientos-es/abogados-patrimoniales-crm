-- Run with a database-administrator connection after all migrations.
-- A missing publication or a FOR ALL TABLES publication is deliberately unchanged.
do $$
declare
  published_crm_tables text;
begin
  if not exists (
    select 1 from pg_catalog.pg_publication
    where pubname = 'supabase_realtime' and not puballtables
  ) then
    return;
  end if;

  select string_agg(tablename, ', ' order by tablename)
  into published_crm_tables
  from pg_catalog.pg_publication_tables
  where pubname = 'supabase_realtime'
    and schemaname = 'public'
    and tablename in ('crm_notifications', 'crm_opportunities', 'crm_onboardings', 'crm_cases');

  if published_crm_tables is not null then
    raise exception 'Unexpected CRM tables still in supabase_realtime: %', published_crm_tables;
  end if;
end;
$$;
