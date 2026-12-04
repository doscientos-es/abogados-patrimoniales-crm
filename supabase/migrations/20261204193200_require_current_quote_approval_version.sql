-- Ensure a new approval always matches the positive current quote version.
-- Do not change reviewer eligibility, legacy approval snapshots, or the progression of a sent quote.
do $$
declare
  definition text;
  anchor constant text := $anchor$  if next_quote ->> 'estado' = 'Validado' and (next_quote ->> 'validadoVersion')::integer$anchor$;
  guard constant text := $guard$  if next_quote ->> 'estado' = 'Validado' and (
    previous_quote ->> 'estado' is distinct from 'Validado'
    or previous_quote ->> 'validadoVersion' is distinct from next_quote ->> 'validadoVersion'
  ) and (
    coalesce(next_quote ->> 'version', '') !~ '^[1-9][0-9]{0,9}$'
    or next_quote ->> 'validadoVersion' is distinct from next_quote ->> 'version'
  ) then
    raise exception 'La validación debe corresponder a la versión vigente del presupuesto.' using errcode = '23514';
  end if;
$guard$;
begin
  select pg_get_functiondef(
    'public.crm_save_opportunity_details(uuid,integer,jsonb,public.crm_opportunity_stage,text,text)'::regprocedure
  ) into definition;
  if position(guard in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected quote approval implementation; version guard not applied';
  end if;
  execute replace(definition, anchor, guard || anchor);
end;
$$;
