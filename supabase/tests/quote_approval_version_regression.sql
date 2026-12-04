-- Run only against an isolated test database. All rows are synthetic and rolled back.
begin;

do $$
declare
  actor_owner uuid := gen_random_uuid();
  actor_admin uuid := gen_random_uuid();
  actor_lawyer uuid := gen_random_uuid();
  actor_preparer uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  lead uuid;
  actor uuid;
  saved public.crm_opportunities;
  to_review jsonb := '{"version":2,"estado":"Pendiente de validación"}';
  approved jsonb := '{"version":2,"estado":"Validado","validadoVersion":2}';
  recorded jsonb := '{"version":2,"estado":"Envío registrado","validadoVersion":2,"versionEnviada":2,"destinatario":"pruebas@example.invalid","canal":"Email","fechaEnvio":"2026-12-01"}';
  historical jsonb := '{"version":0,"estado":"Validado","validadoVersion":0,"validadoPor":"Registro histórico"}';
begin
  insert into auth.users(id,email) values
    (actor_owner,actor_owner::text||'@test.invalid'), (actor_admin,actor_admin::text||'@test.invalid'),
    (actor_lawyer,actor_lawyer::text||'@test.invalid'), (actor_preparer,actor_preparer::text||'@test.invalid');
  insert into public.crm_firms(id,name) values (firm,'Firma de pruebas');
  insert into public.crm_firm_members(firm_id,user_id,role,status) values
    (firm,actor_owner,'owner','active'), (firm,actor_admin,'admin','active'),
    (firm,actor_lawyer,'lawyer','active'), (firm,actor_preparer,'paralegal','active');
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name)
    values (contact,firm,'TEST-'||contact::text,'person','lead','Contacto ficticio');

  -- Legacy owner/admin approval and the lawyer review currently use the same compatibility RPC.
  foreach actor in array array[actor_owner, actor_admin, actor_lawyer] loop
    execute 'reset role';
    lead := gen_random_uuid();
    insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage,details,assigned_to)
      values (lead,firm,contact,'TEST-'||lead::text,'Validación ficticia','validation',
        jsonb_build_object('presupuesto',to_review), actor);
    perform set_config('request.jwt.claim.sub', actor::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub',actor,'role','authenticated')::text,true);
    execute 'set local role authenticated';

    begin
      perform public.crm_save_opportunity_details(
        lead,1,jsonb_build_object('presupuesto',approved || '{"validadoVersion":1}'::jsonb),null,null,null
      );
      raise exception 'Mismatched approval version did not fail';
    exception when check_violation then
      if sqlerrm <> 'La validación debe corresponder a la versión vigente del presupuesto.' then raise; end if;
    end;
    begin
      perform public.crm_save_opportunity_details(
        lead,1,jsonb_build_object('presupuesto',approved - 'validadoVersion'),null,null,null
      );
      raise exception 'Missing approval version did not fail';
    exception when check_violation then
      if sqlerrm <> 'La validación debe corresponder a la versión vigente del presupuesto.' then raise; end if;
    end;
    select * into saved from public.crm_save_opportunity_details(
      lead,1,jsonb_build_object('presupuesto',approved),null,null,null
    );
    if saved.details -> 'presupuesto' is distinct from approved then
      raise exception 'Valid approval was not saved for %',actor;
    end if;
  end loop;

  -- Manual acceptance sync restores the validated version of a quote whose send already exists.
  execute 'reset role';
  lead := gen_random_uuid();
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage,details)
    values (lead,firm,contact,'TEST-'||lead::text,'Envío ficticio','validation',
      jsonb_build_object('presupuesto',recorded));
  perform set_config('request.jwt.claim.sub', actor_preparer::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',actor_preparer,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  select * into saved from public.crm_save_opportunity_details(
    lead,1,jsonb_build_object('presupuesto',recorded || '{"estado":"Validado"}'::jsonb),null,null,null
  );
  select * into saved from public.crm_save_opportunity_details(
    lead,saved.version,jsonb_build_object('presupuesto',recorded || '{"estado":"Enviado al cliente"}'::jsonb),
    'engagement','Enviado al cliente','Envío ya registrado'
  );
  if saved.stage is distinct from 'engagement' then raise exception 'Previously sent quote did not advance'; end if;

  -- Existing historical approvals are not normalized by unrelated saves.
  execute 'reset role';
  lead := gen_random_uuid();
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage,details)
    values (lead,firm,contact,'TEST-'||lead::text,'Aprobación histórica ficticia','validation',
      jsonb_build_object('presupuesto',historical));
  perform set_config('request.jwt.claim.sub', actor_owner::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',actor_owner,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  select * into saved from public.crm_save_opportunity_details(
    lead,1,jsonb_build_object('presupuesto',historical,'prueba',true),null,null,null
  );
  if saved.details -> 'presupuesto' is distinct from historical then raise exception 'Historical approval changed'; end if;

  execute 'reset role';
  lead := gen_random_uuid();
  insert into public.crm_opportunities(id,firm_id,contact_id,reference,title,stage,details)
    values (lead,firm,contact,'TEST-'||lead::text,'Borrador histórico ficticio','validation',
      jsonb_build_object('presupuesto','{"version":0,"estado":"Pendiente de validación"}'::jsonb));
  execute 'set local role authenticated';
  begin
    perform public.crm_save_opportunity_details(
      lead,1,jsonb_build_object('presupuesto',historical),null,null,null
    );
    raise exception 'Nonpositive current version did not fail';
  exception when check_violation then
    if sqlerrm <> 'La validación debe corresponder a la versión vigente del presupuesto.' then raise; end if;
  end;
end;
$$;

rollback;
