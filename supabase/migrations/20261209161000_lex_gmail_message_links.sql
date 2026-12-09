-- Linked Gmail metadata only. The OAuth connection migration came first.
create table lex_gmail_private.message_links (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  firm_id uuid not null references public.crm_firms(id),
  mailbox_subject_digest bytea not null check (octet_length(mailbox_subject_digest) = 32),
  message_digest bytea not null check (octet_length(message_digest) = 32),
  case_id uuid,
  lead_id uuid,
  contact_id uuid,
  direction text not null check (direction in ('received', 'sent')),
  occurred_at timestamptz not null check (isfinite(occurred_at)),
  source text not null check (source in ('manual', 'automatic')),
  linked_by uuid not null,
  linked_at timestamptz not null default pg_catalog.clock_timestamp(),
  unlinked_by uuid,
  unlinked_at timestamptz,
  foreign key (firm_id, case_id) references public.crm_cases(firm_id, id),
  foreign key (firm_id, lead_id) references public.crm_opportunities(firm_id, id),
  foreign key (firm_id, contact_id) references public.crm_contacts(firm_id, id),
  check (num_nonnulls(case_id, lead_id, contact_id) = 1),
  check (num_nonnulls(unlinked_by, unlinked_at) in (0, 2))
);

alter table lex_gmail_private.message_links enable row level security;
revoke all on lex_gmail_private.message_links from public, anon, authenticated, service_role;
comment on table lex_gmail_private.message_links is
  'Private Gmail link ledger. An old link may be closed once, never updated to a different destination or overwritten.';

create unique index lex_gmail_one_active_message_link
  on lex_gmail_private.message_links (firm_id, mailbox_subject_digest, message_digest)
  where unlinked_at is null;
create index lex_gmail_message_link_lookup
  on lex_gmail_private.message_links (firm_id, mailbox_subject_digest, message_digest);
create index lex_gmail_case_link_history
  on lex_gmail_private.message_links (firm_id, case_id, occurred_at desc, id)
  where unlinked_at is null and case_id is not null;
create index lex_gmail_lead_link_history
  on lex_gmail_private.message_links (firm_id, lead_id, occurred_at desc, id)
  where unlinked_at is null and lead_id is not null;
create index lex_gmail_contact_link_history
  on lex_gmail_private.message_links (firm_id, contact_id, occurred_at desc, id)
  where unlinked_at is null and contact_id is not null;

create function lex_gmail_private.can_read_link_target(target_firm uuid, target_kind text, target_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select public.crm_is_firm_member(target_firm) and case target_kind
    when 'case' then exists (
      select 1 from public.crm_cases c
      where c.firm_id = target_firm and c.id = target_id and public.crm_can_access_case(c.id)
    )
    when 'lead' then exists (
      select 1 from public.crm_opportunities l where l.firm_id = target_firm and l.id = target_id
    )
    when 'contact' then exists (
      select 1 from public.crm_contacts c where c.firm_id = target_firm and c.id = target_id
    )
    else false
  end;
$$;

-- Acquire a lock before checking ACLs so reassignment, archive and revocation
-- cannot change the evaluated record between permission check and insert.
create function lex_gmail_private.lock_link_target(
  target_firm uuid, target_kind text, target_id uuid, reject_archived boolean
) returns boolean language plpgsql set search_path = '' as $$
begin
  case target_kind
    when 'case' then
      perform 1 from public.crm_cases c where c.firm_id = target_firm and c.id = target_id
        and (not reject_archived or pg_catalog.lower(pg_catalog.btrim(c.general_status)) not in ('archived', 'archivado'))
        for share;
    when 'lead' then
      perform 1 from public.crm_opportunities l where l.firm_id = target_firm and l.id = target_id
        and (not reject_archived or l.archived_at is null) for share;
    when 'contact' then
      perform 1 from public.crm_contacts c where c.firm_id = target_firm and c.id = target_id
        and (not reject_archived or c.status <> 'archived') for share;
    else return false;
  end case;
  if not found then return false; end if;
  return lex_gmail_private.can_read_link_target(target_firm, target_kind, target_id);
end;
$$;

create function lex_gmail_private.guard_link_ledger()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.unlinked_at is null and new.unlinked_at is not null and new.unlinked_by is not null
      and (pg_catalog.to_jsonb(old) - 'unlinked_at' - 'unlinked_by')
          = (pg_catalog.to_jsonb(new) - 'unlinked_at' - 'unlinked_by') then
      return new;
    end if;
  end if;
  raise exception 'El historial de correo no se puede reescribir.' using errcode = '42501';
end;
$$;

create trigger lex_gmail_link_history_write_once
before update or delete on lex_gmail_private.message_links
for each row execute function lex_gmail_private.guard_link_ledger();

-- Service only. The actor comes from the authenticated Edge session; the tag,
-- message ID, direction and time must come from this actor's Google connection.
-- NULL target kind/id with an expected link removes the active link. A move
-- closes the old row and inserts a new one in the same transaction.
create function public.lex_gmail_write_link(
  target_firm uuid,
  target_user uuid,
  connection_tag text,
  provider_message_id text,
  message_direction text,
  message_occurred_at timestamptz,
  target_kind text,
  target_id uuid,
  link_source text default 'manual',
  expected_link_id uuid default null
) returns uuid language plpgsql security definer set search_path = ''
set "request.jwt.claim.sub" = '' set "request.jwt.claims" = '{}' as $$
declare
  subject_key bytea;
  message_key bytea;
  old_link lex_gmail_private.message_links;
  result_id uuid;
begin
  if target_firm is null or target_user is null
    or connection_tag is null or connection_tag !~ '^[A-Za-z0-9_-]{43}$'
    or provider_message_id is null or provider_message_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or message_direction is null or message_direction not in ('received', 'sent')
    or message_occurred_at is null or not pg_catalog.isfinite(message_occurred_at)
    or link_source is null or link_source not in ('manual', 'automatic')
    or (target_kind is null) <> (target_id is null)
    or (target_kind is null and expected_link_id is null)
    or (target_kind is not null and target_kind not in ('case', 'lead', 'contact'))
    or (link_source = 'automatic' and expected_link_id is not null) then
    raise exception 'Solicitud de correo no válida.' using errcode = '22023';
  end if;
  perform 1 from public.crm_firm_members m where m.firm_id = target_firm
    and m.user_id = target_user and m.status = 'active' for share;
  if not found then raise exception 'Correo o destino no disponible.' using errcode = '42501'; end if;

  select pg_catalog.sha256(pg_catalog.convert_to(c.google_sub, 'UTF8')) into subject_key
  from lex_gmail_private.connections c
  where c.firm_id = target_firm and c.user_id = target_user
    and c.connected_at is not null and
      pg_catalog.rtrim(pg_catalog.translate(
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(c.encrypted_refresh, 'UTF8')), 'base64'),
        '+/', '-_'), '=') = connection_tag
  for share;
  if not found then raise exception 'Correo o destino no disponible.' using errcode = '42501'; end if;

  -- Use the same canonical case and firm ACL functions as a browser user.
  -- These settings are function-local (see SET clauses), never connection-wide.
  perform pg_catalog.set_config('request.jwt.claim.sub', target_user::text, true);
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', target_user)::text, true);
  if target_kind is not null
    and not lex_gmail_private.lock_link_target(target_firm, target_kind, target_id, true) then
    raise exception 'Correo o destino no disponible.' using errcode = '42501';
  end if;

  message_key := pg_catalog.sha256(pg_catalog.convert_to(provider_message_id, 'UTF8'));
  -- Serialize first insertion, move and unlink for this message; the partial
  -- unique index independently enforces the invariant if this logic changes.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    target_firm::text || ':' || pg_catalog.encode(subject_key, 'hex') || ':' || pg_catalog.encode(message_key, 'hex'), 0));
  select * into old_link from lex_gmail_private.message_links g
    where g.firm_id = target_firm and g.mailbox_subject_digest = subject_key
      and g.message_digest = message_key and g.unlinked_at is null for update;

  if old_link.id is not null then
    if old_link.linked_by = target_user and
      ((target_kind = 'case' and old_link.case_id = target_id)
       or (target_kind = 'lead' and old_link.lead_id = target_id)
       or (target_kind = 'contact' and old_link.contact_id = target_id)) then
      return old_link.id;
    end if;

    -- Do not reveal whether a different/hidden destination is already linked.
    if expected_link_id is distinct from old_link.id or old_link.linked_by <> target_user
       or not lex_gmail_private.lock_link_target(target_firm,
         case when old_link.case_id is not null then 'case'
           when old_link.lead_id is not null then 'lead' else 'contact' end,
         coalesce(old_link.case_id, old_link.lead_id, old_link.contact_id), false) then
      raise exception 'Correo o destino no disponible.' using errcode = '42501';
    end if;
    update lex_gmail_private.message_links g
      set unlinked_by = target_user, unlinked_at = pg_catalog.clock_timestamp()
      where g.id = old_link.id;
  elsif expected_link_id is not null then
    if target_kind is null and exists (
      select 1 from lex_gmail_private.message_links g where g.id = expected_link_id
        and g.firm_id = target_firm and g.mailbox_subject_digest = subject_key
        and g.message_digest = message_key and g.unlinked_by = target_user
    ) then return null; end if;
    raise exception 'Correo o destino no disponible.' using errcode = '42501';
  elsif link_source = 'automatic' and exists (
    select 1 from lex_gmail_private.message_links g where g.firm_id = target_firm
      and g.mailbox_subject_digest = subject_key and g.message_digest = message_key
  ) then
    -- A background refresh must never undo a deliberate unlink.
    return null;
  end if;
  if target_kind is null then return null; end if;

  insert into lex_gmail_private.message_links (
    firm_id, mailbox_subject_digest, message_digest, case_id, lead_id, contact_id,
    direction, occurred_at, source, linked_by
  ) values (target_firm, subject_key, message_key,
    case when target_kind = 'case' then target_id end,
    case when target_kind = 'lead' then target_id end,
    case when target_kind = 'contact' then target_id end,
    coalesce(old_link.direction, message_direction), coalesce(old_link.occurred_at, message_occurred_at),
    link_source, target_user
  ) returning id into result_id;
  return result_id;
end;
$$;

create function public.lex_gmail_list_links(
  target_firm uuid, target_kind text, target_id uuid, max_rows integer default 50
) returns table (id uuid, direction text, occurred_at timestamptz, linked_at timestamptz, source text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.direction, g.occurred_at, g.linked_at, g.source
  from lex_gmail_private.message_links g
  where auth.uid() is not null
    and lex_gmail_private.can_read_link_target(target_firm, target_kind, target_id)
    and g.firm_id = target_firm and g.unlinked_at is null
    and ((target_kind = 'case' and g.case_id = target_id)
      or (target_kind = 'lead' and g.lead_id = target_id)
      or (target_kind = 'contact' and g.contact_id = target_id))
  order by g.occurred_at desc, g.id
  limit least(greatest(coalesce(max_rows, 50), 1), 100);
$$;

revoke all on function lex_gmail_private.can_read_link_target(uuid, text, uuid),
  lex_gmail_private.lock_link_target(uuid, text, uuid, boolean),
  lex_gmail_private.guard_link_ledger() from public, anon, authenticated, service_role;
revoke all on function public.lex_gmail_write_link(uuid, uuid, text, text, text, timestamptz, text, uuid, text, uuid),
  public.lex_gmail_list_links(uuid, text, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.lex_gmail_write_link(uuid, uuid, text, text, text, timestamptz, text, uuid, text, uuid)
  to service_role;
grant execute on function public.lex_gmail_list_links(uuid, text, uuid, integer) to authenticated;

notify pgrst, 'reload schema';
