begin;
do $$
declare
  f uuid := gen_random_uuid(); second_firm uuid := gen_random_uuid();
  admin uuid := gen_random_uuid(); lawyer uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  pdf text := f::text || '/' || gen_random_uuid()::text || '.pdf';
  other_pdf text := second_firm::text || '/' || gen_random_uuid()::text || '.pdf';
  m public.crm_client_manual_versions;
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[admin,lawyer,other]) actor;
  insert into public.crm_firms(id,name) values (f,'Prueba manual PDF'),(second_firm,'Otro despacho PDF');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(f,admin,'owner','active'),(f,lawyer,'lawyer','active'),(second_firm,other,'admin','active');
  insert into storage.objects(id,bucket_id,name,owner_id,metadata) values
    (gen_random_uuid(),'crm-client-manuals',pdf,admin::text,'{"mimetype":"application/pdf"}'),
    (gen_random_uuid(),'crm-client-manuals',other_pdf,other::text,'{"mimetype":"application/pdf"}');
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  begin
    perform public.crm_publish_client_manual_pdf(f,0,'Bienvenida',pdf);
    raise exception 'Un abogado publicó un PDF sin permiso';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', admin::text, true);
  begin
    perform public.crm_publish_client_manual_pdf(f,0,'Bienvenida',other_pdf);
    raise exception 'Se publicó un PDF de otro despacho';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_publish_client_manual_pdf(f,0,'Bienvenida',f::text || '/' || gen_random_uuid()::text || '.pdf');
    raise exception 'Se publicó un PDF no subido';
  exception when invalid_parameter_value then null;
  end;
  select * into m from public.crm_publish_client_manual_pdf(f,0,'Bienvenida',pdf);
  if m.version <> 1 or m.pdf_path is distinct from pdf then raise exception 'No se vinculó el PDF a v1'; end if;
  select * into m from public.crm_publish_client_manual_pdf(f,0,'Bienvenida',pdf);
  if m.version <> 1 then raise exception 'Un reintento duplicó la versión'; end if;
  select * into m from public.crm_publish_client_manual(f,1,'Texto nuevo','Hola {cliente}','','');
  if m.version <> 2 or m.pdf_path is not null then raise exception 'No funciona la publicación de texto'; end if;
  if (select pdf_path from public.crm_client_manual_versions where firm_id=f and version=1)
    is distinct from pdf then raise exception 'Se perdió el PDF de la versión anterior'; end if;
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  set local role authenticated;
  if not exists (select 1 from storage.objects where name=pdf) then
    raise exception 'Un miembro del despacho no pudo ver el PDF publicado';
  end if;
  if exists (select 1 from storage.objects where name=other_pdf) then
    raise exception 'Se pudo ver un PDF no publicado de otro despacho';
  end if;
  perform set_config('request.jwt.claim.sub', other::text, true);
  if exists (select 1 from storage.objects where name=pdf) then
    raise exception 'Un administrador ajeno pudo leer el PDF publicado';
  end if;
  reset role;
  if (select public from storage.buckets where id='crm-client-manuals') is distinct from false
    then raise exception 'El bucket debe ser privado'; end if;
end $$;
rollback;
