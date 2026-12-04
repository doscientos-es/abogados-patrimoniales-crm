-- Intervinientes por bandos, causante, instancias judiciales y catálogo de juzgados.
-- Compatible hacia atrás: las columnas nuevas son nulas en registros anteriores y no se reclasifica nada.

-- 1. Intervinientes: bando, tipo semántico, parte representada y remisión a otro profesional.
alter table public.crm_case_participants
  add column if not exists side text check (side in ('ours', 'opposing', 'interested', 'general')),
  add column if not exists role_key text,
  add column if not exists represented_party_id uuid,
  add column if not exists shared_with_participant_id uuid,
  add column if not exists is_principal boolean not null default false;

alter table public.crm_case_participants
  add constraint crm_case_participants_scope_key unique (firm_id, case_id, id),
  add constraint crm_case_participants_party_fk foreign key (firm_id, case_id, represented_party_id)
    references public.crm_case_participants (firm_id, case_id, id),
  add constraint crm_case_participants_shared_fk foreign key (firm_id, case_id, shared_with_participant_id)
    references public.crm_case_participants (firm_id, case_id, id);

create unique index if not exists crm_case_participants_one_principal
  on public.crm_case_participants (firm_id, case_id) where is_principal;
create index if not exists crm_case_participants_party_idx
  on public.crm_case_participants (firm_id, case_id, represented_party_id) where represented_party_id is not null;
create index if not exists crm_case_participants_shared_idx
  on public.crm_case_participants (firm_id, case_id, shared_with_participant_id) where shared_with_participant_id is not null;

-- Bandos admitidos por clave de tipo (matriz pendiente de visto bueno de Igor).
create or replace function public.crm_participant_role_sides(role_key text)
returns text[] language sql immutable set search_path = public as $$
  select case role_key
    when 'cliente' then array['ours']
    when 'colitigante' then array['ours']
    when 'representante' then array['ours']
    when 'contrario' then array['opposing']
    when 'letrado' then array['ours', 'opposing']
    when 'procurador' then array['ours', 'opposing']
    when 'perito_parte' then array['ours', 'opposing']
    when 'familiar' then array['ours', 'opposing']
    when 'persona_contacto' then array['ours', 'opposing']
    when 'heredero' then array['interested'] when 'legatario' then array['interested']
    when 'conyuge_viudo' then array['interested'] when 'usufructuario' then array['interested']
    when 'comunero' then array['interested'] when 'acreedor' then array['interested']
    when 'deudor' then array['interested'] when 'arrendador' then array['interested']
    when 'arrendatario' then array['interested'] when 'propietario' then array['interested']
    when 'comprador' then array['interested'] when 'vendedor' then array['interested']
    when 'otro_rol' then array['interested']
    when 'notario' then array['general'] when 'contador_partidor' then array['general']
    when 'albacea' then array['general'] when 'comisario' then array['general']
    when 'administrador' then array['general'] when 'perito_judicial' then array['general']
    when 'proveedor' then array['general'] when 'profesional' then array['general']
    else null
  end;
$$;

create or replace function public.crm_validate_case_participant()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  parent public.crm_case_participants;
  original public.crm_case_participants;
  primary_id uuid;
  allowed text[];
begin
  if new.side is null then
    if new.role_key is not null or new.represented_party_id is not null
       or new.shared_with_participant_id is not null or new.is_principal then
      raise exception 'Participant side is required for classified participants' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.role_key is not null then
    allowed := public.crm_participant_role_sides(new.role_key);
    if allowed is null or not (new.side = any (allowed)) then
      raise exception 'Participant type % is not valid for side %', new.role_key, new.side using errcode = '23514';
    end if;
  end if;
  if new.represented_party_id is not null and new.side in ('interested', 'general') then
    raise exception 'Only our side and the opposing side admit represented parties' using errcode = '23514';
  end if;
  if new.role_key in ('letrado', 'procurador', 'perito_parte') and new.represented_party_id is null then
    raise exception 'Participant type % must hang from a party', new.role_key using errcode = '23514';
  end if;
  if new.represented_party_id is not null and (tg_op = 'INSERT'
     or new.represented_party_id is distinct from old.represented_party_id
     or new.side is distinct from old.side) then
    select * into parent from public.crm_case_participants
      where id = new.represented_party_id and firm_id = new.firm_id and case_id = new.case_id;
    if new.represented_party_id = new.id or not found or parent.represented_party_id is not null
       or parent.shared_with_participant_id is not null or parent.side is distinct from new.side
       or parent.details ? 'retiradoEn' then
      raise exception 'Parent must be an active root of the same branch' using errcode = '23514';
    end if;
  end if;
  if new.shared_with_participant_id is not null and (tg_op = 'INSERT'
     or new.shared_with_participant_id is distinct from old.shared_with_participant_id
     or new.represented_party_id is distinct from old.represented_party_id) then
    select * into original from public.crm_case_participants
      where id = new.shared_with_participant_id and firm_id = new.firm_id and case_id = new.case_id;
    if not found or original.id = new.id or original.shared_with_participant_id is not null
       or original.represented_party_id is null or original.details ? 'retiradoEn'
       or new.role_key is null or original.role_key is distinct from new.role_key
       or new.represented_party_id is null or new.represented_party_id = original.represented_party_id then
      raise exception 'A shared link must point to an active professional of another party' using errcode = '23514';
    end if;
    new.contact_id := original.contact_id;
    new.name := original.name;
  end if;
  select primary_contact_id into primary_id from public.crm_cases
    where id = new.case_id and firm_id = new.firm_id;
  if new.is_principal and (new.contact_id is distinct from primary_id or new.side <> 'ours'
     or new.role_key is distinct from 'cliente' or new.represented_party_id is not null
     or new.shared_with_participant_id is not null) then
    raise exception 'The principal contact must be the root client of our side' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    if old.is_principal and (not new.is_principal or new.side <> old.side
       or new.contact_id is distinct from old.contact_id or new.details ? 'retiradoEn') then
      raise exception 'The principal contact cannot be moved or removed' using errcode = '23514';
    end if;
    if new.details ? 'retiradoEn' and not (old.details ? 'retiradoEn') and exists (
      select 1 from public.crm_case_participants c
      where c.firm_id = new.firm_id and c.case_id = new.case_id and not (c.details ? 'retiradoEn')
        and (c.represented_party_id = new.id or c.shared_with_participant_id = new.id)
    ) then
      raise exception 'Participant still has active dependents' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

create trigger crm_case_participants_validate before insert or update on public.crm_case_participants
  for each row execute function public.crm_validate_case_participant();


-- 2. Causante del expediente.
alter table public.crm_cases
  add column if not exists deceased_contact_id uuid,
  add column if not exists deceased_on date,
  add constraint crm_cases_deceased_fk foreign key (firm_id, deceased_contact_id)
    references public.crm_contacts (firm_id, id) on delete set null (deceased_contact_id);

-- 3. Catálogo de juzgados por despacho (el ID estable es la referencia; el código oficial es texto).
create table public.crm_judicial_courts (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.crm_firms(id) on delete cascade,
  official_code text check (official_code is null or official_code ~ '^[0-9]+$'),
  name text not null check (char_length(btrim(name)) between 1 and 300),
  previous_name text not null default '' check (char_length(previous_name) <= 300),
  territory text not null default '' check (char_length(territory) <= 120),
  judicial_district text not null default '' check (char_length(judicial_district) <= 120),
  source text not null default 'manual' check (source in ('justizia', 'manual')),
  active boolean not null default true,
  edited_by_firm boolean not null default false,
  version integer not null default 1,
  created_by uuid default auth.uid(),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  check (source = 'manual' or official_code is not null)
);
create unique index crm_judicial_courts_code_key on public.crm_judicial_courts (firm_id, official_code)
  where official_code is not null;
create index crm_judicial_courts_firm_active_idx on public.crm_judicial_courts (firm_id, active, territory);

create or replace function public.crm_mark_court_edited()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and old.source = 'justizia'
     and (new.name, new.previous_name, new.territory, new.judicial_district)
       is distinct from (old.name, old.previous_name, old.territory, old.judicial_district) then
    new.edited_by_firm := true;
  end if;
  return new;
end;
$$;
create trigger crm_judicial_courts_edited before update on public.crm_judicial_courts
  for each row execute function public.crm_mark_court_edited();
create trigger crm_judicial_courts_scope before update on public.crm_judicial_courts
  for each row execute function public.crm_reject_firm_scope_change();
create trigger crm_judicial_courts_touch before update on public.crm_judicial_courts
  for each row execute function public.crm_touch_entity();

-- 4. Instancias judiciales del expediente (baja lógica; una sola vigente).
create table public.crm_case_judicial_instances (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  case_id uuid not null,
  court_id uuid,
  phase text not null check (char_length(btrim(phase)) between 1 and 120),
  procedure_reference text not null default '' check (char_length(procedure_reference) <= 120),
  nig text not null default '' check (char_length(nig) <= 60),
  is_current boolean not null default false,
  removed_at timestamptz,
  removed_by uuid,
  version integer not null default 1,
  created_by uuid default auth.uid(),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (firm_id, case_id) references public.crm_cases (firm_id, id) on delete cascade,
  foreign key (firm_id, court_id) references public.crm_judicial_courts (firm_id, id),
  check (not is_current or removed_at is null)
);
create unique index crm_case_judicial_instances_one_current
  on public.crm_case_judicial_instances (firm_id, case_id) where is_current and removed_at is null;
create index crm_case_judicial_instances_case_idx on public.crm_case_judicial_instances (firm_id, case_id);
create index crm_case_judicial_instances_court_idx on public.crm_case_judicial_instances (firm_id, court_id);
create trigger crm_case_judicial_instances_scope before update on public.crm_case_judicial_instances
  for each row execute function public.crm_reject_firm_scope_change();
create trigger crm_case_judicial_instances_touch before update on public.crm_case_judicial_instances
  for each row execute function public.crm_touch_entity();

alter table public.crm_judicial_courts enable row level security;
alter table public.crm_case_judicial_instances enable row level security;
create policy crm_judicial_courts_read on public.crm_judicial_courts for select to authenticated
  using (public.crm_is_firm_member(firm_id));
create policy crm_judicial_courts_insert on public.crm_judicial_courts for insert to authenticated
  with check (source = 'manual' and public.crm_has_firm_role(firm_id, array['owner', 'admin']::public.crm_member_role[]));
create policy crm_judicial_courts_update on public.crm_judicial_courts for update to authenticated
  using (public.crm_has_firm_role(firm_id, array['owner', 'admin']::public.crm_member_role[]))
  with check (public.crm_has_firm_role(firm_id, array['owner', 'admin']::public.crm_member_role[]));
create policy crm_case_judicial_instances_read on public.crm_case_judicial_instances for select to authenticated
  using (public.crm_can_access_case(case_id));
grant select, insert, update on public.crm_judicial_courts to authenticated;
grant select on public.crm_case_judicial_instances to authenticated;
revoke all on public.crm_judicial_courts, public.crm_case_judicial_instances from anon;

-- 5. Helper interno: bloquea el expediente y comprueba acceso. No se expone a la API.
create or replace function public.crm_lock_case_for_edit(target_case_id uuid)
returns public.crm_cases language plpgsql security definer set search_path = public as $$
declare locked public.crm_cases;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into locked from public.crm_cases where id = target_case_id for update;
  if not found or not public.crm_can_access_case(target_case_id) then
    raise exception 'Case not found or forbidden' using errcode = '42501';
  end if;
  return locked;
end;
$$;
revoke all on function public.crm_lock_case_for_edit(uuid) from public, anon, authenticated;


-- 6. Orden dentro de un grupo de hermanos (raíces de una rama o profesionales de una parte).
create or replace function public.crm_participant_siblings(
  target_case_id uuid, target_side text, target_parent_id uuid
) returns setof public.crm_case_participants language sql stable security definer set search_path = public as $$
  select p.* from public.crm_case_participants p
  where p.case_id = target_case_id and p.side = target_side and not p.is_principal
    and not (p.details ? 'retiradoEn')
    and p.represented_party_id is not distinct from target_parent_id
  order by coalesce((p.details ->> 'orden')::numeric, 0), p.created_at, p.id;
$$;
revoke all on function public.crm_participant_siblings(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.crm_next_participant_order(
  target_case_id uuid, target_side text, target_parent_id uuid
) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(max(coalesce((s.details ->> 'orden')::numeric, 0)), 0)::integer + 10
  from public.crm_participant_siblings(target_case_id, target_side, target_parent_id) s;
$$;
revoke all on function public.crm_next_participant_order(uuid, text, uuid) from public, anon, authenticated;

-- Devuelve el vínculo raíz del contacto principal, creándolo o adoptando el heredado si hace falta.
create or replace function public.crm_ensure_principal_participant(target_case public.crm_cases, principal_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare found_id uuid;
begin
  select id into found_id from public.crm_case_participants
    where case_id = target_case.id and is_principal and not (details ? 'retiradoEn');
  if found_id is not null then return found_id; end if;
  select id into found_id from public.crm_case_participants
    where case_id = target_case.id and contact_id = target_case.primary_contact_id and side is null
      and not (details ? 'retiradoEn') and coalesce(details ->> 'titularId', '') = ''
      and role ~* '(cliente|principal)'
    order by created_at, id limit 1;
  if found_id is not null then
    update public.crm_case_participants
      set side = 'ours', role_key = 'cliente', is_principal = true,
          details = details || jsonb_build_object('orden', 0)
      where id = found_id;
    return found_id;
  end if;
  insert into public.crm_case_participants (firm_id, case_id, contact_id, name, role, side, role_key, is_principal, details)
  values (target_case.firm_id, target_case.id, target_case.primary_contact_id,
          coalesce(nullif(btrim(principal_name), ''), 'Cliente'), 'Cliente', 'ours', 'cliente', true,
          jsonb_build_object('tipo', 'Cliente', 'orden', 0))
  returning id into found_id;
  return found_id;
end;
$$;
revoke all on function public.crm_ensure_principal_participant(public.crm_cases, text) from public, anon, authenticated;

-- 7. Alta o edición de un interviniente clasificado por bando.
create or replace function public.crm_save_case_participant(
  target_case_id uuid, target_participant_id uuid, new_side text, new_role_key text, new_role text,
  new_contact_id uuid, new_member_id uuid, new_name text, new_ref text, new_description text,
  new_parent_id uuid, attach_to_principal boolean default false, new_shared_with_id uuid default null,
  principal_name text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  locked public.crm_cases;
  existing public.crm_case_participants;
  parent_id uuid := new_parent_id;
  shared public.crm_case_participants;
  saved_id uuid;
  group_changed boolean;
  base_details jsonb;
begin
  locked := public.crm_lock_case_for_edit(target_case_id);
  if nullif(btrim(new_role), '') is null then raise exception 'Participant type is required'; end if;
  if new_side is null then raise exception 'Participant side is required'; end if;
  if attach_to_principal then parent_id := public.crm_ensure_principal_participant(locked, principal_name); end if;
  if new_shared_with_id is not null then
    select * into shared from public.crm_case_participants
      where id = new_shared_with_id and case_id = target_case_id;
    if not found then raise exception 'Shared participant not found'; end if;
    new_contact_id := shared.contact_id; new_name := shared.name; new_member_id := null;
  end if;
  if (new_contact_id is null) = (new_member_id is null) and new_shared_with_id is null then
    raise exception 'Select a directory contact or a firm member';
  end if;
  if new_member_id is not null and not exists (
    select 1 from public.crm_firm_members where firm_id = locked.firm_id and user_id = new_member_id and status = 'active'
  ) then raise exception 'Member must belong to the same firm'; end if;
  base_details := jsonb_build_object('tipo', btrim(new_role), 'ref', btrim(coalesce(new_ref, '')),
                                     'descripcion', btrim(coalesce(new_description, '')));
  if target_participant_id is null then
    insert into public.crm_case_participants (firm_id, case_id, contact_id, name, role, side, role_key,
      represented_party_id, shared_with_participant_id, details)
    values (locked.firm_id, target_case_id, new_contact_id, btrim(new_name), btrim(new_role), new_side,
      nullif(new_role_key, ''), parent_id, new_shared_with_id,
      base_details || jsonb_build_object('orden', public.crm_next_participant_order(target_case_id, new_side, parent_id))
        || case when new_member_id is not null then jsonb_build_object('miembroId', new_member_id) else '{}'::jsonb end)
    returning id into saved_id;
    return saved_id;
  end if;
  select * into existing from public.crm_case_participants
    where id = target_participant_id and case_id = target_case_id for update;
  if not found or existing.details ? 'retiradoEn' then raise exception 'Participant not found in this case'; end if;
  if existing.is_principal then
    new_side := existing.side; new_role_key := existing.role_key; parent_id := null;
    new_contact_id := existing.contact_id; new_member_id := null; new_name := existing.name;
    new_role := existing.role; new_shared_with_id := null;
  end if;
  group_changed := existing.side is distinct from new_side or existing.represented_party_id is distinct from parent_id;
  update public.crm_case_participants set
    contact_id = new_contact_id, name = btrim(new_name), role = btrim(new_role), side = new_side,
    role_key = nullif(new_role_key, ''), represented_party_id = parent_id, shared_with_participant_id = new_shared_with_id,
    details = (details - 'miembroId') || base_details
      || case when new_member_id is not null then jsonb_build_object('miembroId', new_member_id) else '{}'::jsonb end
      || case when group_changed and not existing.is_principal
           then jsonb_build_object('orden', public.crm_next_participant_order(target_case_id, new_side, parent_id))
           else '{}'::jsonb end
  where id = target_participant_id;
  return target_participant_id;
end;
$$;

-- 8. Mover dentro de su grupo, con orden calculado en servidor.
create or replace function public.crm_move_case_participant(target_participant_id uuid, direction text)
returns void language plpgsql security definer set search_path = public as $$
declare
  item public.crm_case_participants;
  ids uuid[];
  pos integer;
  swap_pos integer;
  tmp uuid;
begin
  if direction not in ('up', 'down') then raise exception 'Invalid direction'; end if;
  select * into item from public.crm_case_participants where id = target_participant_id;
  if not found then raise exception 'Participant not found'; end if;
  perform public.crm_lock_case_for_edit(item.case_id);
  select * into item from public.crm_case_participants where id = target_participant_id for update;
  if item.side is null or item.is_principal or item.details ? 'retiradoEn' then
    raise exception 'This participant cannot be reordered' using errcode = '23514';
  end if;
  select array_agg(s.id order by coalesce((s.details ->> 'orden')::numeric, 0), s.created_at, s.id)
    into ids from public.crm_participant_siblings(item.case_id, item.side, item.represented_party_id) s;
  pos := array_position(ids, item.id);
  swap_pos := case direction when 'up' then pos - 1 else pos + 1 end;
  if pos is null or swap_pos < 1 or swap_pos > array_length(ids, 1) then return; end if;
  tmp := ids[pos]; ids[pos] := ids[swap_pos]; ids[swap_pos] := tmp;
  update public.crm_case_participants p
    set details = p.details || jsonb_build_object('orden', o.n * 10)
    from unnest(ids) with ordinality as o(id, n)
    where p.id = o.id;
end;
$$;


-- 9. Retirar con hijos y remisiones. Orden: remisiones → hijos → interviniente. Todo o nada.
create or replace function public.crm_remove_case_participant(
  target_participant_id uuid, children_strategy text default 'retire',
  destination_parent_id uuid default null, retire_linked boolean default false
) returns void language plpgsql security definer set search_path = public as $$
declare
  item public.crm_case_participants;
  stamp jsonb;
  child_ids uuid[];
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
    update public.crm_case_participants c
      set represented_party_id = destination_parent_id,
          details = c.details || jsonb_build_object('orden',
            public.crm_next_participant_order(item.case_id, c.side, destination_parent_id))
      where c.id = any (child_ids);
    child_ids := '{}';
  end if;
  if exists (select 1 from public.crm_case_participants r
    where r.case_id = item.case_id and not (r.details ? 'retiradoEn')
      and r.shared_with_participant_id = any (child_ids || item.id)) then
    if not retire_linked then
      raise exception 'Participant has shared links; confirm to retire them' using errcode = '23503';
    end if;
    update public.crm_case_participants r set details = r.details || stamp
      where r.case_id = item.case_id and not (r.details ? 'retiradoEn')
        and r.shared_with_participant_id = any (child_ids || item.id);
  end if;
  update public.crm_case_participants c set details = c.details || stamp
    where c.case_id = item.case_id and not (c.details ? 'retiradoEn')
      and (c.id = any (child_ids) or c.details ->> 'titularId' = item.id::text);
  update public.crm_case_participants set details = details || stamp where id = item.id;
end;
$$;

-- 10. Causante (con traslado opcional desde un vínculo heredado).
create or replace function public.crm_set_case_deceased(
  target_case_id uuid, target_expected_version integer, new_contact_id uuid, new_deceased_on date,
  source_participant_id uuid default null
) returns public.crm_cases language plpgsql security definer set search_path = public as $$
declare
  locked public.crm_cases;
  updated_case public.crm_cases;
begin
  locked := public.crm_lock_case_for_edit(target_case_id);
  if locked.version <> target_expected_version then
    raise exception 'Case changed by another user; reload before saving' using errcode = '40001';
  end if;
  if new_contact_id is not null and not exists (
    select 1 from public.crm_contacts where id = new_contact_id and firm_id = locked.firm_id
  ) then raise exception 'Deceased contact must belong to the same firm'; end if;
  if source_participant_id is not null then
    if locked.deceased_contact_id is not null and new_contact_id is distinct from locked.deceased_contact_id then
      raise exception 'The case already has a different deceased person; review it first' using errcode = '23514';
    end if;
    update public.crm_case_participants
      set details = details || jsonb_build_object('retiradoEn', now(), 'retiradoPor', auth.uid(), 'trasladadoACausante', true)
      where id = source_participant_id and case_id = target_case_id and not (details ? 'retiradoEn')
        and (role ~* 'causante' or coalesce(details ->> 'tipo', '') ~* 'causante');
    if not found then raise exception 'Legacy deceased link not found'; end if;
  end if;
  update public.crm_cases set deceased_contact_id = new_contact_id, deceased_on = new_deceased_on
    where id = target_case_id returning * into updated_case;
  return updated_case;
end;
$$;

-- 11. Instancias judiciales.
create or replace function public.crm_save_judicial_instance(
  target_case_id uuid, target_instance_id uuid, new_court_id uuid, new_phase text,
  new_procedure_reference text, new_nig text, make_current boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  locked public.crm_cases;
  existing public.crm_case_judicial_instances;
  has_current boolean;
  saved_id uuid;
  becomes_current boolean;
begin
  locked := public.crm_lock_case_for_edit(target_case_id);
  if locked.nature <> 'judicial' then raise exception 'The case is not judicial' using errcode = '23514'; end if;
  if nullif(btrim(new_phase), '') is null then raise exception 'Phase is required'; end if;
  if target_instance_id is not null then
    select * into existing from public.crm_case_judicial_instances
      where id = target_instance_id and case_id = target_case_id and removed_at is null for update;
    if not found then raise exception 'Instance not found'; end if;
  end if;
  if new_court_id is not null and not exists (
    select 1 from public.crm_judicial_courts c where c.id = new_court_id and c.firm_id = locked.firm_id
      and (c.active or c.id = existing.court_id)
  ) then raise exception 'Court is not available' using errcode = '23514'; end if;
  select exists (select 1 from public.crm_case_judicial_instances
    where case_id = target_case_id and removed_at is null and is_current and id is distinct from target_instance_id)
    into has_current;
  becomes_current := coalesce(make_current, false) or not has_current
    or coalesce(existing.is_current, false);
  if becomes_current then
    update public.crm_case_judicial_instances set is_current = false
      where case_id = target_case_id and removed_at is null and is_current and id is distinct from target_instance_id;
  end if;
  if target_instance_id is null then
    insert into public.crm_case_judicial_instances (firm_id, case_id, court_id, phase, procedure_reference, nig, is_current)
    values (locked.firm_id, target_case_id, new_court_id, btrim(new_phase),
            btrim(coalesce(new_procedure_reference, '')), btrim(coalesce(new_nig, '')), becomes_current)
    returning id into saved_id;
  else
    update public.crm_case_judicial_instances set court_id = new_court_id, phase = btrim(new_phase),
      procedure_reference = btrim(coalesce(new_procedure_reference, '')), nig = btrim(coalesce(new_nig, '')),
      is_current = becomes_current
    where id = target_instance_id;
    saved_id := target_instance_id;
  end if;
  return saved_id;
end;
$$;

create or replace function public.crm_remove_judicial_instance(
  target_instance_id uuid, replacement_instance_id uuid default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  item public.crm_case_judicial_instances;
  others integer;
begin
  select * into item from public.crm_case_judicial_instances where id = target_instance_id;
  if not found then raise exception 'Instance not found'; end if;
  perform public.crm_lock_case_for_edit(item.case_id);
  select * into item from public.crm_case_judicial_instances where id = target_instance_id and removed_at is null for update;
  if not found then raise exception 'Instance not found'; end if;
  if item.is_current then
    select count(*) into others from public.crm_case_judicial_instances
      where case_id = item.case_id and removed_at is null and id <> item.id;
    if others > 0 and (replacement_instance_id is null or not exists (
      select 1 from public.crm_case_judicial_instances
      where id = replacement_instance_id and case_id = item.case_id and removed_at is null and id <> item.id
    )) then raise exception 'Choose the instance that replaces the current one' using errcode = '23514'; end if;
  end if;
  update public.crm_case_judicial_instances
    set is_current = false, removed_at = now(), removed_by = auth.uid() where id = item.id;
  if item.is_current and replacement_instance_id is not null then
    update public.crm_case_judicial_instances set is_current = true where id = replacement_instance_id;
  end if;
end;
$$;

-- 12. Importación idempotente del snapshot oficial; no reactiva bajas ni pisa ediciones del despacho.
create or replace function public.crm_import_judicial_courts(target_firm_id uuid, courts jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare affected integer;
begin
  if auth.uid() is null or not public.crm_has_firm_role(target_firm_id, array['owner', 'admin']::public.crm_member_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(courts) <> 'array' then raise exception 'courts must be an array'; end if;
  insert into public.crm_judicial_courts (firm_id, official_code, name, previous_name, territory, judicial_district, source)
  select target_firm_id, c ->> 'code', c ->> 'name', coalesce(c ->> 'previousName', ''),
         coalesce(c ->> 'territory', ''), coalesce(c ->> 'district', ''), 'justizia'
  from jsonb_array_elements(courts) c
  on conflict (firm_id, official_code) where official_code is not null do update
    set name = excluded.name, previous_name = excluded.previous_name,
        territory = excluded.territory, judicial_district = excluded.judicial_district
    where crm_judicial_courts.source = 'justizia' and not crm_judicial_courts.edited_by_firm
      and (crm_judicial_courts.name, crm_judicial_courts.previous_name, crm_judicial_courts.territory,
           crm_judicial_courts.judicial_district)
        is distinct from (excluded.name, excluded.previous_name, excluded.territory, excluded.judicial_district);
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.crm_save_case_participant(uuid, uuid, text, text, text, uuid, uuid, text, text, text, uuid, boolean, uuid, text) from public, anon;
revoke all on function public.crm_move_case_participant(uuid, text) from public, anon;
revoke all on function public.crm_remove_case_participant(uuid, text, uuid, boolean) from public, anon;
revoke all on function public.crm_set_case_deceased(uuid, integer, uuid, date, uuid) from public, anon;
revoke all on function public.crm_save_judicial_instance(uuid, uuid, uuid, text, text, text, boolean) from public, anon;
revoke all on function public.crm_remove_judicial_instance(uuid, uuid) from public, anon;
revoke all on function public.crm_import_judicial_courts(uuid, jsonb) from public, anon;
grant execute on function public.crm_save_case_participant(uuid, uuid, text, text, text, uuid, uuid, text, text, text, uuid, boolean, uuid, text) to authenticated;
grant execute on function public.crm_move_case_participant(uuid, text) to authenticated;
grant execute on function public.crm_remove_case_participant(uuid, text, uuid, boolean) to authenticated;
grant execute on function public.crm_set_case_deceased(uuid, integer, uuid, date, uuid) to authenticated;
grant execute on function public.crm_save_judicial_instance(uuid, uuid, uuid, text, text, text, boolean) to authenticated;
grant execute on function public.crm_remove_judicial_instance(uuid, uuid) to authenticated;
grant execute on function public.crm_import_judicial_courts(uuid, jsonb) to authenticated;

-- 13. Materializa el vínculo del contacto principal (idempotente) para colgarle contactos internos.
create or replace function public.crm_ensure_case_principal(target_case_id uuid, principal_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare locked public.crm_cases;
begin
  locked := public.crm_lock_case_for_edit(target_case_id);
  return public.crm_ensure_principal_participant(locked, principal_name);
end;
$$;
revoke all on function public.crm_ensure_case_principal(uuid, text) from public, anon;
grant execute on function public.crm_ensure_case_principal(uuid, text) to authenticated;

