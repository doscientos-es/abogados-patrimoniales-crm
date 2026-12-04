begin;
do $$
declare
  f uuid:=gen_random_uuid(); second_firm uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); lawyer uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
  m public.crm_client_manual_versions;
begin
  insert into auth.users(id,email)
  select actor, actor::text||'@test.invalid' from unnest(array[admin,lawyer,other]) actor;
  insert into public.crm_firms(id,name) values (f,'Prueba manual'),(second_firm,'Otro despacho');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
  values(f,admin,'owner','active'),(f,lawyer,'lawyer','active'),(second_firm,other,'admin','active');
  perform set_config('request.jwt.claim.sub', lawyer::text, true);
  begin
    perform public.crm_publish_client_manual(f,0,'Bienvenida','Texto','','');
    raise exception 'Un abogado publicó el manual sin permiso';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', other::text, true);
  begin
    perform public.crm_publish_client_manual(f,0,'Bienvenida','Texto','','');
    raise exception 'Un administrador ajeno publicó el manual';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', admin::text, true);
  select * into m from public.crm_publish_client_manual(f,0,'Bienvenida','Hola {cliente}','','');
  if m.version<>1 then raise exception 'No se publicó v1'; end if;
  select * into m from public.crm_publish_client_manual(f,1,'Bienvenida','Hola {cliente}','','');
  if m.version<>1 then raise exception 'Publicar sin cambios no debe duplicar versiones'; end if;
  begin
    perform public.crm_publish_client_manual(f,0,'Antigua','Texto','','');
    raise exception 'Se aceptó una referencia de edición obsoleta';
  exception when serialization_failure then null;
  end;
  select * into m from public.crm_publish_client_manual(f,1,'Bienvenida','Hola {cliente}, te atendemos en {email_despacho}','','fixture@test.invalid');
  if m.version<>2 or (select body from public.crm_client_manual_versions where firm_id=f and version=1)<>'Hola {cliente}'
    then raise exception 'La publicación nueva no debe modificar la original'; end if;
  if has_table_privilege('authenticated','public.crm_client_manual_versions','INSERT')
    or has_table_privilege('authenticated','public.crm_client_manual_versions','UPDATE')
    or has_table_privilege('anon','public.crm_client_manual_versions','SELECT')
    then raise exception 'Los clientes no deben poder saltarse la política de versiones'; end if;
end $$;
rollback;
