-- Keep every existing business check in the legacy RPC. Replace only its authorization
-- predicate, so the case editor enforces the same assignment-aware ACL as case reads.
begin;
do $$
declare
  target regprocedure := 'public.crm_update_case(uuid,integer,text,text,text,text,text,text,text,public.crm_priority,uuid,date,date,text,text)'::regprocedure;
  definition text := pg_get_functiondef(target);
  old_check text := $old$if not public.crm_is_firm_member(current_case.firm_id) then raise exception 'Forbidden'; end if;$old$;
  new_check text := $new$if not public.crm_can_access_case(current_case.id) then raise exception 'Case not found'; end if;$new$;
begin
  if position(new_check in definition) > 0 then return; end if;
  if (length(definition) - length(replace(definition, old_check, ''))) <> length(old_check) then
    raise exception 'Unexpected crm_update_case definition; review without overwriting existing behavior';
  end if;
  execute replace(definition, old_check, new_check);
end;
$$;
commit;
