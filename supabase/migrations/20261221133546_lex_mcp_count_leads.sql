begin;

-- Keep the aggregate behind the same consent boundary as the CRM lead reads.
create function public.crm_mcp_oauth_count_leads(p_access text)
returns jsonb language plpgsql security definer
set search_path = ''
as $$
declare
  v_lease lex_mcp.oauth_leases;
  v_counts jsonb;
begin
  begin
    v_lease := lex_mcp.oauth_resolve_access(p_access, array['leads:read']);
  exception
    when sqlstate 'LM401' then return jsonb_build_object('ok', false, 'error', 'unauthorized');
    when sqlstate 'LM403' then return jsonb_build_object('ok', false, 'error', 'forbidden');
    when sqlstate 'LM429' then return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end;

  with stage_counts as (
    select o.stage, count(*) as total,
      count(*) filter (where o.assigned_to = v_lease.user_id) as assigned
    from public.crm_opportunities o
    where o.firm_id = v_lease.firm_id and o.archived_at is null
    group by o.stage
  )
  select jsonb_build_object(
    'firmTotal', coalesce(sum(s.total), 0),
    'assignedToMe', coalesce(sum(s.assigned), 0),
    'byStage', coalesce(jsonb_agg(jsonb_build_object(
      'stage', s.stage, 'firmTotal', s.total, 'assignedToMe', s.assigned
    ) order by s.stage), '[]'::jsonb)
  ) into v_counts
  from stage_counts s;

  return jsonb_build_object('ok', true, 'data', v_counts);
end;
$$;

-- The expanded OAuth transport must be reviewed before it can call this RPC.
revoke all on function public.crm_mcp_oauth_count_leads(text) from public, anon, authenticated, service_role;

commit;
