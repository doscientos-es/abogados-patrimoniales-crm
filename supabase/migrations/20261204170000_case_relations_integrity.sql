-- Nuestro: preserve the integrity of branch links and judicial instances.
-- No data backfill. Legacy lead writers still create unclassified participants.

create or replace function public.crm_remove_judicial_instance(
  target_instance_id uuid, replacement_instance_id uuid default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  item public.crm_case_judicial_instances;
  others integer;
  locked public.crm_cases;
begin
  select * into item from public.crm_case_judicial_instances where id = target_instance_id;
  if not found then raise exception 'Instance not found'; end if;
  locked := public.crm_lock_case_for_edit(item.case_id);
  if locked.nature is distinct from 'judicial' then
    raise exception 'El expediente no es judicial.' using errcode = '23514';
  end if;
  select * into item from public.crm_case_judicial_instances where id = target_instance_id and removed_at is null for update;
  if not found then raise exception 'Instance not found'; end if;
  if item.is_current then
    select count(*) into others from public.crm_case_judicial_instances
      where case_id = item.case_id and removed_at is null and id <> item.id;
    if (others > 0 and replacement_instance_id is null) or
       (replacement_instance_id is not null and not exists (
         select 1 from public.crm_case_judicial_instances
         where id = replacement_instance_id and firm_id = item.firm_id
           and case_id = item.case_id and removed_at is null and id <> item.id
       )) then
      raise exception 'Selecciona una instancia activa del mismo expediente.' using errcode = '23514';
    end if;
  end if;
  update public.crm_case_judicial_instances
    set is_current = false, removed_at = now(), removed_by = auth.uid() where id = item.id;
  if item.is_current and replacement_instance_id is not null then
    update public.crm_case_judicial_instances set is_current = true where id = replacement_instance_id and firm_id = item.firm_id and case_id = item.case_id
      and removed_at is null;
  end if;
end;
$$;

-- Promoting an instance only changes its status, not its editable fields.
create function public.crm_set_current_judicial_instance(target_case_id uuid, target_instance_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare locked public.crm_cases;
begin
  locked := public.crm_lock_case_for_edit(target_case_id);
  if locked.nature is distinct from 'judicial' then
    raise exception 'El expediente no es judicial.' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.crm_case_judicial_instances
    where firm_id = locked.firm_id and case_id = locked.id
      and id = target_instance_id and removed_at is null
  ) then
    raise exception 'La instancia ya no está disponible.' using errcode = '23514';
  end if;
  update public.crm_case_judicial_instances set is_current = false
    where firm_id = locked.firm_id and case_id = locked.id and is_current and id <> target_instance_id;
  update public.crm_case_judicial_instances set is_current = true
    where firm_id = locked.firm_id and case_id = locked.id and id = target_instance_id and not is_current;
end;
$$;
revoke all on function public.crm_set_current_judicial_instance(uuid, uuid) from public, anon;
grant execute on function public.crm_set_current_judicial_instance(uuid, uuid) to authenticated;

create or replace function public.crm_set_case_deceased(
  target_case_id uuid, target_expected_version integer, new_contact_id uuid, new_deceased_on date,
  source_participant_id uuid default null
) returns public.crm_cases language plpgsql security definer set search_path = public as $$
declare
  locked public.crm_cases;
  updated_case public.crm_cases;
begin
  locked := public.crm_lock_case_for_edit(target_case_id);
  if locked.version is distinct from target_expected_version then
    raise exception 'Case changed by another user; reload before saving' using errcode = '40001';
  end if;
  if new_contact_id is not null and not exists (
    select 1 from public.crm_contacts where id = new_contact_id and firm_id = locked.firm_id
  ) then raise exception 'Deceased contact must belong to the same firm'; end if;
  if new_contact_id is null and new_deceased_on is not null then
    raise exception 'Selecciona un contacto antes de indicar la fecha.' using errcode = '22023';
  end if;
  if source_participant_id is not null then
    if locked.deceased_contact_id is not null and new_contact_id is distinct from locked.deceased_contact_id then
      raise exception 'The case already has a different deceased person; review it first' using errcode = '23514';
    end if;
    update public.crm_case_participants
      set details = details || jsonb_build_object('retiradoEn', now(), 'retiradoPor', auth.uid(), 'trasladadoACausante', true)
      where id = source_participant_id and case_id = target_case_id
        and firm_id = locked.firm_id and contact_id = new_contact_id and side is null
        and not (details ? 'retiradoEn') and nullif(details ->> 'titularId', '') is null
        and (lower(btrim(role)) = 'causante' or lower(btrim(details ->> 'tipo')) = 'causante');
    if not found then raise exception 'Legacy deceased link not found'; end if;
  end if;
  update public.crm_cases set deceased_contact_id = new_contact_id, deceased_on = new_deceased_on
    where id = target_case_id returning * into updated_case;
  return updated_case;
end;
$$;

-- Check both sides of each relationship when editing an existing intervention.
create function public.crm_preserve_participant_dependents()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.side is distinct from new.side or old.represented_party_id is distinct from new.represented_party_id then
    if exists (
      select 1 from public.crm_case_participants c
      where c.firm_id = old.firm_id and c.case_id = old.case_id
        and c.represented_party_id = old.id and not (c.details ? 'retiradoEn')
        and (new.side is distinct from c.side or new.represented_party_id is not null)
    ) then
      raise exception 'Traslada o retira sus profesionales antes de cambiar de rama.' using errcode = '23514';
    end if;
  end if;

  if (new.role_key, new.contact_id, new.shared_with_participant_id, new.represented_party_id)
     is distinct from (old.role_key, old.contact_id, old.shared_with_participant_id, old.represented_party_id)
     and exists (
       select 1 from public.crm_case_participants r
       where r.firm_id = old.firm_id and r.case_id = old.case_id
         and r.shared_with_participant_id = old.id and not (r.details ? 'retiradoEn')
         and (new.role_key is distinct from r.role_key or new.contact_id is distinct from r.contact_id
              or new.shared_with_participant_id is not null or new.represented_party_id is null
              or new.represented_party_id = r.represented_party_id)
     ) then
    raise exception 'Reasigna sus vínculos compartidos antes de modificar esta intervención.' using errcode = '23514';
  end if;

  return new;
end;
$$;
revoke all on function public.crm_preserve_participant_dependents() from public, anon, authenticated;
create trigger crm_case_participants_validate_dependents before update on public.crm_case_participants
  for each row execute function public.crm_preserve_participant_dependents();

-- Update the case and deceased contact in a single transaction.
create function public.crm_update_case_with_deceased(
  target_case_id uuid,
  target_expected_version integer,
  new_title text,
  new_area text,
  new_matter_type text,
  new_nature text,
  new_general_status text,
  new_phase text,
  new_operational_status text,
  new_priority public.crm_priority,
  new_assigned_to uuid,
  new_opened_on date,
  new_closed_on date,
  new_next_action text,
  new_current_position text
,
  new_deceased_contact_id uuid,
  new_deceased_on date
) returns public.crm_cases language plpgsql security definer set search_path = '' as $$
declare updated_case public.crm_cases;
begin
  perform public.crm_lock_case_for_edit(target_case_id);
  updated_case := public.crm_update_case(
    target_case_id, target_expected_version, new_title, new_area, new_matter_type, new_nature,
    new_general_status, new_phase, new_operational_status, new_priority, new_assigned_to,
    new_opened_on, new_closed_on, new_next_action, new_current_position
  );
  return public.crm_set_case_deceased(
    target_case_id, updated_case.version, new_deceased_contact_id, new_deceased_on, null
  );
end;
$$;
revoke all on function public.crm_update_case_with_deceased(uuid, integer, text, text, text, text, text, text, text, public.crm_priority, uuid, date, date, text, text, uuid, date) from public, anon;
grant execute on function public.crm_update_case_with_deceased(uuid, integer, text, text, text, text, text, text, text, public.crm_priority, uuid, date, date, text, text, uuid, date) to authenticated;

-- Retire only affected local links; preserve attached contacts when moving their professional.
create or replace function public.crm_remove_case_participant(
  target_participant_id uuid, children_strategy text default 'retire',
  destination_parent_id uuid default null, retire_linked boolean default false
) returns void language plpgsql security definer set search_path = public as $$
declare
  item public.crm_case_participants;
  stamp jsonb;
  child_ids uuid[];
  retired_links uuid[];
  destination_order numeric;
begin
  select * into item from public.crm_case_participants where id = target_participant_id;
  if not found then raise exception 'Participant not found'; end if;
  perform public.crm_lock_case_for_edit(item.case_id);
  select * into item from public.crm_case_participants where id = target_participant_id for update;
  if item.details ? 'retiradoEn' then raise exception 'Participant already removed'; end if;
  if item.is_principal then raise exception 'The principal contact cannot be removed' using errcode = '23514'; end if;
  if children_strategy not in ('retire', 'move') then raise exception 'Invalid strategy'; end if;
  stamp := jsonb_build_object('retiradoEn', now(), 'retiradoPor', auth.uid());
  select coalesce(array_agg(id), '{}') into child_ids from public.crm_case_participants
    where case_id = item.case_id and not (details ? 'retiradoEn') and represented_party_id = item.id;
  if children_strategy = 'move' and cardinality(child_ids) > 0 then
    if destination_parent_id is null or destination_parent_id = item.id then
      raise exception 'A destination party is required to move children' using errcode = '23514';
    end if;
    if exists (select 1 from public.crm_case_participants r
      where r.case_id = item.case_id and not (r.details ? 'retiradoEn')
        and r.shared_with_participant_id = any (child_ids) and r.represented_party_id = destination_parent_id) then
      raise exception 'Destination already holds a shared link to a moved professional' using errcode = '23514';
    end if;
    destination_order := public.crm_next_participant_order(item.case_id, item.side, destination_parent_id);
    with moved as (
      select id, row_number() over (
        order by coalesce((details ->> 'orden')::numeric, 0), created_at, id
      ) as position
      from public.crm_case_participants where id = any (child_ids)
    )
    update public.crm_case_participants c
      set represented_party_id = destination_parent_id,
          details = c.details || jsonb_build_object('orden', destination_order + (moved.position - 1) * 10)
      from moved where c.id = moved.id;
    child_ids := '{}';
  end if;
  select coalesce(array_agg(id), '{}') into retired_links
  from public.crm_case_participants r
  where r.case_id = item.case_id and not (r.details ? 'retiradoEn')
    and r.shared_with_participant_id = any (child_ids || item.id);
  if cardinality(retired_links) > 0 then
    if not retire_linked then
      raise exception 'Participant has shared links; confirm to retire them' using errcode = '23503';
    end if;
    update public.crm_case_participants r set details = r.details || stamp
      where r.case_id = item.case_id and not (r.details ? 'retiradoEn')
        and r.id = any (retired_links);
  end if;
  update public.crm_case_participants c set details = c.details || stamp
    where c.case_id = item.case_id and not (c.details ? 'retiradoEn')
      and (c.id = any (child_ids) or exists (
        select 1 from unnest(child_ids || retired_links || item.id) retired
        where c.details ->> 'titularId' = retired::text
      ));
  update public.crm_case_participants set details = details || stamp where id = item.id;
end;
$$;
