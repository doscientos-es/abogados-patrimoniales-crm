begin;

do $$
declare
  firm uuid := gen_random_uuid(); other_firm uuid := gen_random_uuid();
  author uuid := gen_random_uuid(); colleague uuid := gen_random_uuid();
  email text := 'persona@despacho.test';
  removed jsonb;
begin
  insert into auth.users(id, email)
  select actor, actor::text || '@test.invalid' from unnest(array[author, colleague]) actor;
  insert into public.crm_firms(id, name) values (firm, 'Prueba Gmail'), (other_firm, 'Otro despacho');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
  values (firm, author, 'lawyer', 'active'), (firm, colleague, 'owner', 'active'),
    (other_firm, author, 'lawyer', 'active');

  if pg_catalog.has_schema_privilege('authenticated', 'lex_gmail_private', 'USAGE') then
    raise exception 'El navegador no debe poder consultar el esquema interno';
  end if;
  if pg_catalog.has_function_privilege('anon', 'public.lex_gmail_claim(uuid,text)', 'EXECUTE')
    or pg_catalog.has_function_privilege('authenticated', 'public.lex_gmail_connection(uuid,uuid)', 'EXECUTE')
    or pg_catalog.has_function_privilege('authenticated', 'public.lex_gmail_disconnect(uuid,uuid)', 'EXECUTE')
    or not pg_catalog.has_function_privilege('service_role', 'public.lex_gmail_connection(uuid,uuid)', 'EXECUTE')
  then raise exception 'Permisos incorrectos en RPC de Gmail'; end if;

  execute 'set local role service_role';
  if not public.lex_gmail_begin(firm, author, email, 'first-state', 'nonce', 'encrypted-example-verifier') then
    raise exception 'No inició una transacción activa';
  end if;
  if public.lex_gmail_claim(other_firm, 'first-state') is not null then
    raise exception 'Otro despacho reclamó el estado';
  end if;
  if public.lex_gmail_complete(firm, author, 'first-state', email, 'subject-a', 'fake-encrypted-token')
    then raise exception 'La conexión no debe terminar antes de reclamar'; end if;
  if public.lex_gmail_claim(firm, 'first-state')->>'user_id' is distinct from author::text then
    raise exception 'Reclamación de estado incorrecta';
  end if;
  if public.lex_gmail_claim(firm, 'first-state') is not null then
    raise exception 'Repetición de estado';
  end if;
  if public.lex_gmail_complete(firm, colleague, 'first-state', email, 'subject-a', 'fake-encrypted-token') then
    raise exception 'Otra persona terminó la transacción';
  end if;
  if not public.lex_gmail_complete(firm, author, 'first-state', email, 'subject-a', 'fake-encrypted-token')
    then raise exception 'No pudo completar una autorización legítima'; end if;
  if public.lex_gmail_connection(firm, author)->>'email' is distinct from email
    or public.lex_gmail_connection(firm, colleague) is not null
    or public.lex_gmail_connection(other_firm, author) is not null
  then raise exception 'La conexión no quedó aislada'; end if;

  perform public.lex_gmail_begin(firm, author, email, 'new-state', 'new-nonce', 'new-verifier');
  perform public.lex_gmail_claim(firm, 'new-state');
  if public.lex_gmail_complete(firm, author, 'new-state', email, 'different-google-sub', 'new-token') then
    raise exception 'Se reemplazó la identidad sin desconectar';
  end if;
  removed := public.lex_gmail_disconnect(firm, author);
  if removed->>'token' is distinct from 'fake-encrypted-token'
    or public.lex_gmail_connection(firm, author) is not null
    or public.lex_gmail_complete(firm, author, 'new-state', email, 'subject-a', 'new-token')
  then raise exception 'Desconectar no invalidó credencial y transacción'; end if;

  perform public.lex_gmail_begin(firm, author, email, 'disabled-state', 'nonce', 'verifier');
  perform public.lex_gmail_claim(firm, 'disabled-state');
  execute 'reset role';
  update public.crm_firm_members set status = 'disabled' where firm_id = firm and user_id = author;
  execute 'set local role service_role';
  if public.lex_gmail_complete(firm, author, 'disabled-state', email, 'subject-a', 'new-token')
    or public.lex_gmail_begin(firm, author, email, 'disabled-state-2', 'nonce', 'verifier')
  then raise exception 'La membresía desactivada conservó acceso'; end if;
  execute 'reset role';
end;
$$;

rollback;
