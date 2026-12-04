begin;

do $$
declare
  actor uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  person uuid := gen_random_uuid();
  deceased uuid := gen_random_uuid();
  judicial_case uuid := gen_random_uuid();
  legacy_client uuid := gen_random_uuid();
  legacy_deceased uuid := gen_random_uuid();
  client_party uuid;
  lawyer uuid;
  secondary_contact uuid;
  first_instance uuid;
  appeal uuid;
  saved public.crm_cases;
begin
  insert into auth.users(id, email) values (actor, actor::text || '@test.invalid');
  insert into public.crm_profiles(id) values (actor) on conflict (id) do nothing;
  insert into public.crm_firms(id, name) values (firm, 'Prueba de expediente');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
    values (firm, actor, 'owner', 'active');
  perform set_config('request.jwt.claim.sub', actor::text, true);
  insert into public.crm_contacts(id, firm_id, nature, relationship, display_name, tax_id)
    values (person, firm, 'person', 'client', 'Cliente ficticio', 'LEX-FIXTURE-1'),
           (deceased, firm, 'person', 'third_party', 'Causante ficticio', 'LEX-FIXTURE-2');
  insert into public.crm_cases(id, firm_id, case_number, primary_contact_id, title, nature)
    values (judicial_case, firm, 1, person, 'Expediente ficticio', 'judicial');
  insert into public.crm_case_participants(id, firm_id, case_id, contact_id, role, name)
    values (legacy_client, firm, judicial_case, person, 'Cliente', 'Cliente ficticio'),
           (legacy_deceased, firm, judicial_case, deceased, 'Causante', 'Causante ficticio');

  if public.crm_ensure_case_principal(judicial_case) is distinct from legacy_client
     or public.crm_ensure_case_principal(judicial_case) is distinct from legacy_client then
    raise exception 'Se debe reutilizar el vínculo principal sin duplicarlo.';
  end if;
  select * into saved from public.crm_cases where id = judicial_case;
  saved := public.crm_set_case_deceased(judicial_case, saved.version, deceased, date '2025-01-02', legacy_deceased);
  if saved.deceased_contact_id is distinct from deceased or saved.deceased_on is distinct from date '2025-01-02'
    or not exists (select 1 from public.crm_case_participants where id = legacy_deceased and details ? 'retiradoEn') then
    raise exception 'El traslado conserva la identidad, la fecha y el vínculo histórico.';
  end if;

  saved := public.crm_update_case_with_deceased(judicial_case, saved.version, 'Asunto revisado',
    '', '', 'judicial', 'active', 'intake', 'pending', 'medium', null, current_date, null,
    '', '', deceased, date '2025-01-03');
  if saved.title <> 'Asunto revisado' or saved.deceased_on is distinct from date '2025-01-03' then
    raise exception 'Guardar la ficha debe persistir el expediente y el causante.';
  end if;

  client_party := public.crm_save_case_participant(judicial_case, null, 'ours', 'colitigante',
    'Colitigante', person, null, 'Parte ficticia', '', '', null);
  lawyer := public.crm_save_case_participant(judicial_case, null, 'ours', 'letrado',
    'Letrado', deceased, null, 'Letrado ficticio', '', '', client_party);
  insert into public.crm_case_participants(firm_id, case_id, contact_id, role, name, details)
    values (firm, judicial_case, deceased, 'Contacto interno', 'Contacto ficticio', jsonb_build_object('titularId', lawyer))
    returning id into secondary_contact;
  perform public.crm_remove_case_participant(client_party, 'move', legacy_client);
  if not exists (
    select 1 from public.crm_case_participants where id = lawyer
      and represented_party_id = legacy_client and not (details ? 'retiradoEn')
  ) or not exists (
    select 1 from public.crm_case_participants where id = secondary_contact and not (details ? 'retiradoEn')
  ) then raise exception 'Mover un profesional conserva sus contactos.'; end if;
  perform public.crm_remove_case_participant(lawyer);
  if not exists (
    select 1 from public.crm_case_participants where id = secondary_contact and details ? 'retiradoEn'
  ) then raise exception 'Retirar un profesional conserva el vínculo del contacto como histórico.'; end if;

  first_instance := public.crm_save_judicial_instance(judicial_case, null, null, 'Primera instancia', 'Ordinario 1/2026', '001');
  appeal := public.crm_save_judicial_instance(judicial_case, null, null, 'Apelación', 'Apelación 3/2026', '001');
  perform public.crm_set_current_judicial_instance(judicial_case, appeal);
  if not exists (
    select 1 from public.crm_case_judicial_instances
    where id = appeal and is_current and procedure_reference = 'Apelación 3/2026' and nig = '001'
  ) then raise exception 'Cambiar la actual no debe reescribir los datos del procedimiento.'; end if;
  perform public.crm_remove_judicial_instance(appeal, first_instance);
  if not exists (select 1 from public.crm_case_judicial_instances where id = first_instance and is_current)
    or not exists (select 1 from public.crm_case_judicial_instances where id = appeal and removed_at is not null) then
    raise exception 'Quitar la actual debe conservar su histórico y elegir la sustituta.';
  end if;
end;
$$;

rollback;
