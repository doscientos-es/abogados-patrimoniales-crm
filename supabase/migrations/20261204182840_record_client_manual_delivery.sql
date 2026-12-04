-- Registrar una entrega real. No abre un canal ni envía documentos.
create function public.crm_record_client_manual_delivery(
  target_onboarding_id uuid, target_expected_version integer, manual_version integer,
  delivered_on date, delivery_channel text
) returns public.crm_onboardings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.crm_onboardings;
  actor uuid:=auth.uid();
  evidence jsonb;
begin
  select * into o from public.crm_onboardings where id=target_onboarding_id for update;
  if not found or actor is null or not public.crm_is_firm_member(o.firm_id) then
    raise exception 'Onboarding no disponible' using errcode='42501';
  end if;
  if o.handoff_signed_at is null or o.case_id is not null then
    raise exception 'El manual se registra después del RECIBÍ y antes de abrir el expediente';
  end if;
  if delivered_on is null or delivered_on>(now() at time zone 'Europe/Madrid')::date
    or delivered_on<(o.handoff_signed_at at time zone 'Europe/Madrid')::date
    or delivery_channel is null or delivery_channel not in ('email','whatsapp','presencial') then
    raise exception 'Indica un medio y una fecha de entrega entre el RECIBÍ y hoy';
  end if;
  if not exists(
    select 1 from public.crm_client_manual_versions
    where firm_id=o.firm_id and version=manual_version
  ) then raise exception 'La versión del manual no está disponible en este despacho'; end if;
  evidence:=jsonb_build_object('version',manual_version,'delivered_on',delivered_on,'channel',delivery_channel);
  if exists(
    select 1 from public.crm_onboarding_events
    where onboarding_id=o.id and firm_id=o.firm_id and event_type='manual_delivery_recorded'
      and payload=evidence
  ) then return o; end if;
  if o.version is distinct from target_expected_version then
    raise exception 'El onboarding ha cambiado. Recarga antes de continuar' using errcode='40001';
  end if;
  insert into public.crm_onboarding_events(firm_id,onboarding_id,event_type,actor_id,payload)
  values(o.firm_id,o.id,'manual_delivery_recorded',actor,evidence);
  update public.crm_onboardings set next_action='Abrir expediente' where id=o.id returning * into o;
  return o;
end $$;

revoke all on function public.crm_record_client_manual_delivery(uuid,integer,integer,date,text) from public, anon;
grant execute on function public.crm_record_client_manual_delivery(uuid,integer,integer,date,text) to authenticated;

-- Si el despacho todavía no tiene un manual, no bloqueamos toda la operativa.
-- Si lo publica, el circuito normal requiere constancia de entrega antes de abrir.
do $$
declare
  definition text;
  anchor text := $anchor$    new_assigned_to := current_record.handoff_recipient_id;$anchor$;
  replacement text := $patch$    if exists (
      select 1 from public.crm_client_manual_versions where firm_id=current_record.firm_id
    ) and not exists (
      select 1 from public.crm_onboarding_events where firm_id=current_record.firm_id
        and onboarding_id=current_record.id and event_type='manual_delivery_recorded'
    ) then raise exception 'Registra la entrega del manual antes de abrir el expediente'; end if;
    new_assigned_to := current_record.handoff_recipient_id;$patch$;
begin
  select pg_get_functiondef(
    'public.crm_open_onboarding_case(uuid,integer,text,text,text,text,public.crm_priority,uuid,text,text)'::regprocedure
  ) into definition;
  if position(anchor in definition)=0 then
    raise exception 'Apply onboarding_handoff before enabling manual delivery';
  end if;
  execute replace(definition,anchor,replacement);
end $$;

notify pgrst, 'reload schema';
