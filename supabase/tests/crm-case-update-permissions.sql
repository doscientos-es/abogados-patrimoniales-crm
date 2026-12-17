-- Run only against a disposable migrated fixture database.
begin;

do $$
declare
  actor uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  other_firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  foreign_contact uuid := gen_random_uuid();
  assigned uuid := gen_random_uuid();
  unassigned uuid := gen_random_uuid();
  foreign_case uuid := gen_random_uuid();
  attempted_case uuid;
  update_result public.crm_cases;
  refused boolean;
begin
  insert into auth.users(id,email) values
    (actor,'actor-case-edit@fixture.invalid'),
    (owner_id,'owner-case-edit@fixture.invalid'),
    (other_id,'other-case-edit@fixture.invalid');
  insert into public.crm_firms(id,name) values (firm,'Synthetic office'), (other_firm,'Foreign office');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,actor,'lawyer','active'),(firm,owner_id,'owner','active'),(other_firm,other_id,'owner','active');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.crm_contacts(id,firm_id,nature,relationship,display_name)
    values (contact,firm,'person','lead','Fixture'), (foreign_contact,other_firm,'person','lead','Foreign fixture');
  insert into public.crm_cases(id,firm_id,primary_contact_id,case_number,title,nature,assigned_to)
    values (assigned,firm,contact,921,'Assigned','extrajudicial',actor),
      (unassigned,firm,contact,922,'Unassigned','extrajudicial',owner_id),
      (foreign_case,other_firm,foreign_contact,923,'Foreign','extrajudicial',other_id);

  perform set_config('request.jwt.claim.sub',actor::text,true);
  foreach attempted_case in array array[unassigned,foreign_case,gen_random_uuid()] loop
    refused := false;
    begin
      perform public.crm_update_case(attempted_case,1,'Forbidden edit','','','extrajudicial',
        'active','review','open','medium',null,null,null,'','');
    exception when raise_exception then
      if sqlerrm <> 'Case not found' then raise; end if;
      refused := true;
    end;
    if not refused then raise exception 'Unassigned, foreign or missing case was not denied'; end if;
  end loop;

  select * into update_result from public.crm_update_case(assigned,1,'Updated fixture','','','extrajudicial',
    'active','review','open','medium',actor,null,null,'','');
  if update_result.title <> 'Updated fixture' or update_result.version <= 1 then
    raise exception 'Assigned case did not update or version failed to advance';
  end if;
  refused := false;
  begin
    perform public.crm_update_case(assigned,1,'Stale edit','','','extrajudicial',
      'active','review','open','medium',actor,null,null,'','');
  exception when serialization_failure then
    refused := true;
  end;
  if not refused then raise exception 'Stale version was not denied'; end if;
end;
$$;

rollback;
