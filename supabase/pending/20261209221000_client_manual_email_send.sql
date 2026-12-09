-- Preparar el envío del manual por email: resuelve destinatario y PDF vigente.
-- No envía nada: el envío lo hace la Edge Function y el registro la RPC existente
-- crm_record_client_manual_delivery. El reenvío está permitido: no se bloquea
-- una entrega ya registrada.
create function public.crm_prepare_client_manual_send(
  target_onboarding_id uuid, target_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  actor uuid := auth.uid();
  o public.crm_onboardings;
  c public.crm_contacts;
  m public.crm_client_manual_versions;
  lawyer_name text;
begin
  select * into o from public.crm_onboardings where id = target_onboarding_id;
  if not found or actor is null or not public.crm_is_firm_member(o.firm_id) then
    raise exception 'Onboarding no disponible' using errcode = '42501';
  end if;
  if o.version is distinct from target_expected_version then
    raise exception 'El onboarding ha cambiado. Recarga antes de continuar' using errcode = '40001';
  end if;
  if o.handoff_signed_at is null or o.case_id is not null then
    raise exception 'El manual se envía después del RECIBÍ y antes de abrir el expediente';
  end if;
  select * into m from public.crm_client_manual_versions
    where firm_id = o.firm_id order by version desc limit 1;
  if not found then
    raise exception 'El despacho no tiene un manual publicado';
  end if;
  if m.pdf_path is null then
    raise exception 'El manual vigente no es un PDF';
  end if;
  select * into c from public.crm_contacts where id = o.contact_id;
  if not found or nullif(trim(coalesce(c.email, '')), '') is null then
    raise exception 'El cliente no tiene un email registrado';
  end if;
  select display_name into lawyer_name from public.crm_profiles where id = o.assigned_to;
  return jsonb_build_object(
    'firm_id', o.firm_id,
    'onboarding_id', o.id,
    'contact_email', trim(c.email),
    'contact_name', c.display_name,
    'lawyer_name', coalesce(lawyer_name, 'Abogado responsable'),
    'manual_version', m.version,
    'manual_title', m.title,
    'pdf_path', m.pdf_path,
    'office_phone', m.office_phone,
    'office_email', m.office_email
  );
end $$;

revoke all on function public.crm_prepare_client_manual_send(uuid, integer) from public, anon;
grant execute on function public.crm_prepare_client_manual_send(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
