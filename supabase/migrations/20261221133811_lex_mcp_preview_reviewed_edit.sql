begin;

-- Read the stored proposal using the CRM session. Preparing it with an MCP bearer
-- does not give that bearer access to the current field values or approval.
create function public.crm_mcp_get_reviewed_edit(p_review_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_review lex_mcp.oauth_edit_reviews;
  v_firm_id uuid;
  v_title text;
  v_version integer;
  v_before jsonb;
  v_changes jsonb;
begin
  if v_actor is null then raise exception 'Edit review unavailable' using errcode = '42501'; end if;

  select r.* into v_review
  from lex_mcp.oauth_edit_reviews r
  join lex_mcp.oauth_leases l on l.id = r.lease_id
  join public.crm_firm_members m on m.firm_id = l.firm_id and m.user_id = l.user_id
  join auth.users u on u.id = l.user_id
  where r.id = p_review_id and l.user_id = v_actor
    and r.applied_version is null and r.expires_at > now()
    and l.revoked_at is null and l.expires_at > now()
    and l.crm_actions_consented_at is not null and l.scopes @> lex_mcp.oauth_edit_scope(r.subject)
    and m.status = 'active' and m.role = l.role and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now());
  if not found then raise exception 'Edit review unavailable' using errcode = '42501'; end if;

  perform lex_mcp.oauth_validate_edit(v_review.subject, v_review.changes);
  select l.firm_id into strict v_firm_id from lex_mcp.oauth_leases l where l.id = v_review.lease_id;

  case v_review.subject
    when 'lead' then
      select o.title, o.version, jsonb_build_object('title', o.title, 'description', o.description)
      into v_title, v_version, v_before
      from public.crm_opportunities o
      where o.id = v_review.record_id and o.firm_id = v_firm_id and o.archived_at is null;
    when 'contact' then
      select c.display_name, c.version, jsonb_build_object('email', c.email, 'phone', c.phone)
      into v_title, v_version, v_before
      from public.crm_contacts c
      where c.id = v_review.record_id and c.firm_id = v_firm_id and c.status <> 'archived';
    when 'case' then
      select c.title, c.version, jsonb_build_object('title', c.title, 'nextAction', c.next_action, 'phase', c.phase)
      into v_title, v_version, v_before
      from public.crm_cases c
      where c.id = v_review.record_id and c.firm_id = v_firm_id and public.crm_can_access_case(c.id);
  end case;

  if v_version is null then raise exception 'Edit review unavailable' using errcode = '42501'; end if;
  if v_version <> v_review.expected_version then raise exception 'Version changed' using errcode = '40001'; end if;

  select jsonb_object_agg(c.field, jsonb_build_object('before', v_before->c.field, 'after', c.proposed))
    into v_changes
  from jsonb_each(v_review.changes) c(field, proposed);
  return jsonb_build_object(
    'approvalId', v_review.id, 'subject', v_review.subject, 'recordId', v_review.record_id,
    'recordTitle', v_title, 'expectedVersion', v_version, 'expiresAt', v_review.expires_at, 'changes', v_changes
  );
end;
$$;

-- Enable alongside the CRM's review screen, not as an MCP operation.
revoke all on function public.crm_mcp_get_reviewed_edit(uuid) from public, anon, authenticated, service_role;

commit;
