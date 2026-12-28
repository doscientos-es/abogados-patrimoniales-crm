-- Sin manual publicado, el circuito ordinario ya no omite el paso: exige publicarlo y registrar su entrega.
-- La apertura excepcional sin provisión conserva su propia regla.
do $$
declare
  definition text;
  anchor text := $anchor$    if exists (
      select 1 from public.crm_client_manual_versions where firm_id=current_record.firm_id
    ) and not exists ($anchor$;
  replacement text := $patch$    if not exists (
      select 1 from public.crm_client_manual_versions where firm_id=current_record.firm_id
    ) then raise exception 'Publica el manual del cliente antes de abrir el expediente'; end if;
    if not exists ($patch$;
begin
  select pg_get_functiondef(
    'public.crm_open_onboarding_case(uuid,integer,text,text,text,text,public.crm_priority,uuid,text,text)'::regprocedure
  ) into definition;
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected client manual rule in onboarding case opening';
  end if;
  execute replace(definition, anchor, replacement);
end $$;

notify pgrst, 'reload schema';
