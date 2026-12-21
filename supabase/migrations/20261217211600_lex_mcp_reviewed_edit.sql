-- Dark until the separately reviewed CRM action consent and review UI are enabled.
begin;

create table lex_mcp.oauth_edit_reviews (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null references lex_mcp.oauth_leases(id) on delete cascade,
  subject text not null check (subject in ('lead','contact','case')),
  record_id uuid not null,
  expected_version integer not null check (expected_version > 0),
  changes jsonb not null check (jsonb_typeof(changes) = 'object'),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  applied_version integer
);
create index oauth_edit_reviews_lease_idx on lex_mcp.oauth_edit_reviews (lease_id, expires_at);
alter table lex_mcp.oauth_edit_reviews enable row level security;
revoke all on lex_mcp.oauth_edit_reviews from public, anon, authenticated;

create function lex_mcp.oauth_edit_scope(p_subject text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_subject
    when 'lead' then array['leads:read','leads:write']
    when 'contact' then array['contacts:read','contacts:write']
    when 'case' then array['cases:read','cases:write']
  end
$$;

create function lex_mcp.oauth_validate_edit(p_subject text, p_changes jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_subject is null or p_subject not in ('lead', 'contact', 'case')
    or jsonb_typeof(p_changes) is distinct from 'object'
  then raise exception 'Invalid edit review' using errcode = '22023'; end if;
  -- Validate at the database boundary even though the preparer also validates the patch.
  if p_changes = '{}'::jsonb or octet_length(p_changes::text) > 17200
    or exists (
      select 1 from jsonb_each(p_changes) e(key,value)
      where jsonb_typeof(e.value) <> 'string'
         or not (case p_subject
           when 'lead' then e.key in ('title','description')
           when 'contact' then e.key in ('email','phone')
           when 'case' then e.key in ('title','nextAction')
           else false end)
    ) then raise exception 'Invalid edit review' using errcode = '22023'; end if;

  if p_changes ? 'title' and char_length(btrim(p_changes->>'title')) not between 1 and 240
    or p_changes ? 'description' and char_length(p_changes->>'description') > 4000
    or p_changes ? 'nextAction' and char_length(p_changes->>'nextAction') > 4000
    or p_changes ? 'email' and (
      char_length(p_changes->>'email') > 254 or (p_changes->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
    or p_changes ? 'phone' and (p_changes->>'phone') !~ '^[+0-9(). -]{5,32}$'
  then raise exception 'Invalid edit review' using errcode = '22023'; end if;

end;
$$;

-- Returns only a short-lived approval locator. The bearer cannot approve it.
create function public.crm_mcp_oauth_prepare_edit(
  p_access text, p_subject text, p_record_id uuid, p_version integer, p_changes jsonb
) returns jsonb language plpgsql security definer
set search_path = ''
as $$
declare
  consent lex_mcp.oauth_leases;
  actual_version integer;
  review_id uuid;
  expires timestamptz;
  v_previous_claims text := current_setting('request.jwt.claims', true);
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
begin
  perform lex_mcp.oauth_validate_edit(p_subject, p_changes);
  if p_record_id is null or p_version is null or p_version <= 0 then
    raise exception 'Invalid edit review' using errcode = '22023';
  end if;
  consent := lex_mcp.oauth_resolve_access(p_access, lex_mcp.oauth_edit_scope(p_subject));
  perform set_config('request.jwt.claims', jsonb_build_object('sub', consent.user_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', consent.user_id::text, true);
  case p_subject
    when 'lead' then
      select o.version into actual_version from public.crm_opportunities o
      where o.id = p_record_id and o.firm_id = consent.firm_id and o.archived_at is null;
    when 'contact' then
      select c.version into actual_version from public.crm_contacts c
      where c.id = p_record_id and c.firm_id = consent.firm_id and c.status <> 'archived';
    when 'case' then
      select c.version into actual_version from public.crm_cases c
      where c.id = p_record_id and c.firm_id = consent.firm_id and public.crm_can_access_case(c.id);
  end case;
  if actual_version is null then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
  if actual_version <> p_version then raise exception 'Version changed' using errcode = '40001'; end if;
  insert into lex_mcp.oauth_edit_reviews (lease_id, subject, record_id, expected_version, changes)
    values (consent.id, p_subject, p_record_id, p_version, p_changes)
    returning id, expires_at into review_id, expires;
  perform set_config('request.jwt.claims', coalesce(v_previous_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  return jsonb_build_object('approvalId', review_id, 'expiresAt', expires);
end;
$$;

-- After approval, only the user's CRM session can execute the stored patch.
-- The MCP bearer is deliberately not accepted here.
create function public.crm_mcp_apply_reviewed_edit(p_review_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  review lex_mcp.oauth_edit_reviews;
  consent lex_mcp.oauth_leases;
  lead public.crm_opportunities;
  person public.crm_contacts;
  matter public.crm_cases;
  next_version integer;
begin
  if auth.uid() is null then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
  select r.* into review from lex_mcp.oauth_edit_reviews r
  join lex_mcp.oauth_leases l on l.id = r.lease_id
  join public.crm_firm_members m on m.firm_id = l.firm_id and m.user_id = l.user_id
  join auth.users u on u.id = l.user_id
  where r.id = p_review_id and l.user_id = auth.uid()
    and l.revoked_at is null and l.expires_at > now() and r.expires_at > now()
    and l.crm_actions_consented_at is not null and l.scopes @> lex_mcp.oauth_edit_scope(r.subject)
    and m.status = 'active' and m.role = l.role and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
  for update of r, l for share of m, u;
  if not found then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
  select l.* into strict consent from lex_mcp.oauth_leases l where l.id = review.lease_id;

  perform lex_mcp.oauth_validate_edit(review.subject, review.changes);

  case review.subject
    when 'lead' then
      select o.* into lead from public.crm_opportunities o
        where o.id = review.record_id and o.firm_id = consent.firm_id and o.archived_at is null for update;
      if not found then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
      if review.applied_version is null then
        select edited.version into next_version from public.crm_update_opportunity(
          lead.id, review.expected_version, coalesce(review.changes->>'title', lead.title),
          lead.area, lead.priority, lead.operational_status, lead.source,
          coalesce(review.changes->>'description',lead.description), lead.assigned_to, lead.estimated_amount
        ) edited;
      end if;
    when 'contact' then
      select c.* into person from public.crm_contacts c
        where c.id = review.record_id and c.firm_id = consent.firm_id and c.status <> 'archived' for update;
      if not found then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
      if review.applied_version is null then
        update public.crm_contacts c set email=coalesce(review.changes->>'email',c.email),
          phone=coalesce(review.changes->>'phone',c.phone),version=c.version+1
        where c.id=person.id and c.firm_id=consent.firm_id and c.version=review.expected_version
        returning c.version into next_version;
        if not found then raise exception 'Version changed' using errcode = '40001'; end if;
      end if;
    when 'case' then
      select c.* into matter from public.crm_cases c
        where c.id = review.record_id and c.firm_id = consent.firm_id and public.crm_can_access_case(c.id) for update;
      if not found then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
      if review.applied_version is null then
        select edited.version into next_version from public.crm_update_case(
          matter.id, review.expected_version, coalesce(review.changes->>'title',matter.title),
          matter.area, matter.matter_type, matter.nature, matter.general_status, matter.phase,
          matter.operational_status, matter.priority, matter.assigned_to, matter.opened_on, matter.closed_on,
          coalesce(review.changes->>'nextAction',matter.next_action), matter.current_position
        ) edited;
      end if;
  end case;

  if review.applied_version is null then
    update lex_mcp.oauth_edit_reviews set applied_version = next_version
      where id = review.id;
  end if;
  return jsonb_build_object('id',review.record_id,'version',coalesce(review.applied_version,next_version));
end;
$$;

revoke all on function lex_mcp.oauth_edit_scope(text), lex_mcp.oauth_validate_edit(text, jsonb),
  public.crm_mcp_oauth_prepare_edit(text, text, uuid, integer, jsonb), public.crm_mcp_apply_reviewed_edit(uuid)
from public, anon, authenticated;
commit;
