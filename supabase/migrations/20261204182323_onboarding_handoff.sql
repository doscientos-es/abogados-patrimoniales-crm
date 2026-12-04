-- El traspaso de onboarding se firma sobre el asunto aún sin expediente.
alter table public.crm_onboardings
  add column handoff_recipient_id uuid references public.crm_profiles(id) on delete restrict,
  add column handoff_requested_at timestamptz,
  add column handoff_signed_at timestamptz;

create function public.crm_request_onboarding_handoff(
  target_onboarding_id uuid, target_expected_version integer, recipient_id uuid, handoff_note text
) returns public.crm_onboardings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.crm_onboardings;
  actor uuid := auth.uid();
begin
  select * into o from public.crm_onboardings where id = target_onboarding_id for update;
  if not found or actor is null or not public.crm_has_firm_role(o.firm_id, array['owner','admin','lawyer']::public.crm_member_role[])
    then raise exception 'Onboarding no disponible' using errcode = '42501'; end if;
  if o.assigned_to is distinct from actor and not public.crm_has_firm_role(o.firm_id, array['owner','admin']::public.crm_member_role[])
    then raise exception 'Solo el responsable o administración pueden preparar el traspaso' using errcode = '42501'; end if;
  if o.version is distinct from target_expected_version
    then raise exception 'El onboarding ha cambiado. Recarga antes de continuar' using errcode = '40001'; end if;
  if o.case_id is not null or o.payment_confirmed_on is null or o.handoff_signed_at is not null
    then raise exception 'El traspaso requiere pago cotejado y no puede modificarse después de firmar o abrir el expediente'; end if;
  if recipient_id is null or not exists (
    select 1 from public.crm_firm_members
    where firm_id=o.firm_id and user_id=recipient_id and status='active'
      and role in ('owner','admin','lawyer')
  ) then raise exception 'Selecciona un abogado en activo del despacho'; end if;
  if char_length(coalesce(handoff_note,'')) > 2000 then raise exception 'Máximo 2000 caracteres'; end if;
  if o.handoff_recipient_id = recipient_id then return o; end if;
  update public.crm_onboardings set handoff_recipient_id=recipient_id,
    handoff_requested_at=now(), next_action='Firmar RECIBÍ'
    where id=o.id returning * into o;
  insert into public.crm_onboarding_events(firm_id,onboarding_id,event_type,payload)
  values(o.firm_id,o.id,'handoff_requested',jsonb_build_object('recipient_id',recipient_id,'summary',trim(coalesce(handoff_note,''))));
  return o;
end $$;

create function public.crm_sign_onboarding_handoff(
  target_onboarding_id uuid, target_expected_version integer
) returns public.crm_onboardings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.crm_onboardings;
  actor uuid := auth.uid();
begin
  select * into o from public.crm_onboardings where id=target_onboarding_id for update;
  if not found or actor is null or o.handoff_recipient_id is distinct from actor
    or not public.crm_has_firm_role(o.firm_id, array['owner','admin','lawyer']::public.crm_member_role[])
    then raise exception 'Solo puede firmar el abogado receptor' using errcode = '42501'; end if;
  if o.handoff_signed_at is not null then return o; end if;
  if o.version is distinct from target_expected_version
    then raise exception 'El onboarding ha cambiado. Recarga antes de continuar' using errcode = '40001'; end if;
  if o.case_id is not null or o.payment_confirmed_on is null or o.handoff_requested_at is null
    then raise exception 'El traspaso no está listo para firmarse'; end if;
  update public.crm_onboardings set handoff_signed_at=now(),
    assigned_to=actor, next_action='Abrir expediente'
    where id=o.id returning * into o;
  insert into public.crm_onboarding_events(firm_id,onboarding_id,event_type,payload)
  values(o.firm_id,o.id,'handoff_signed',jsonb_build_object('recipient_id',actor));
  return o;
end $$;

revoke all on function public.crm_request_onboarding_handoff(uuid,integer,uuid,text) from public, anon;
revoke all on function public.crm_sign_onboarding_handoff(uuid,integer) from public, anon;
grant execute on function public.crm_request_onboarding_handoff(uuid,integer,uuid,text) to authenticated;
grant execute on function public.crm_sign_onboarding_handoff(uuid,integer) to authenticated;

-- Conserva la apertura excepcional sin provisión (con motivo y rol autorizado).
-- Para el circuito ordinario el servidor impone el receptor firmado, aunque la UI envíe otro valor.
do $$
declare
  definition text;
  anchor text := $anchor$  if new_assigned_to is not null and not exists ($anchor$;
  replacement text := $patch$  if current_record.payment_confirmed_on is not null then
    if current_record.handoff_signed_at is null or current_record.handoff_recipient_id is null then
      raise exception 'El abogado receptor debe firmar el RECIBÍ antes de abrir el expediente';
    end if;
    new_assigned_to := current_record.handoff_recipient_id;
    if not exists (
      select 1 from public.crm_firm_members
      where firm_id=current_record.firm_id and user_id=new_assigned_to
        and status='active' and role in ('owner','admin','lawyer')
    ) then raise exception 'El abogado receptor ya no está en activo en el despacho'; end if;
  end if;
  if new_assigned_to is not null and not exists ($patch$;
begin
  select pg_get_functiondef(
    'public.crm_open_onboarding_case(uuid,integer,text,text,text,text,public.crm_priority,uuid,text,text)'::regprocedure
  ) into definition;
  if position(anchor in definition)=0 then
    raise exception 'Unexpected onboarding case opening implementation';
  end if;
  execute replace(definition,anchor,replacement);
end $$;

notify pgrst, 'reload schema';
