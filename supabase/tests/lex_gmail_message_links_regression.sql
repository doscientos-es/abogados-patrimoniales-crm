begin;

do $$
declare
  actor uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid();
  foreign_admin uuid := gen_random_uuid();
  firm uuid := gen_random_uuid();
  other_firm uuid := gen_random_uuid();
  client_id uuid := gen_random_uuid();
  foreign_contact uuid := gen_random_uuid();
  lead_id uuid := gen_random_uuid();
  matter_id uuid := gen_random_uuid();
  restricted_matter uuid := gen_random_uuid();
  original_link uuid;
  moved_link uuid;
  id_for_contact uuid;
  metadata jsonb;
  message_time timestamptz := '2026-01-02T10:00:00Z';
  tag text;
  encrypted_fixture text := 'opaque-encrypted-fixture';
begin
  insert into auth.users(id, email)
    select u, u::text || '@test.invalid'
    from unnest(array[actor, peer, admin_user, foreign_admin]) as u;
  insert into public.crm_profiles(id)
    select u from unnest(array[actor, peer, admin_user, foreign_admin]) as u on conflict do nothing;
  insert into public.crm_firms(id, name) values (firm, 'Fixture Gmail A'), (other_firm, 'Fixture Gmail B');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
    values (firm, actor, 'lawyer', 'active'), (firm, peer, 'lawyer', 'active'),
           (firm, admin_user, 'owner', 'active'), (other_firm, foreign_admin, 'owner', 'active');
  insert into public.crm_contacts(id, firm_id, nature, relationship, display_name, tax_id)
    values (client_id, firm, 'person', 'client', 'Contacto ficticio', 'GMAIL-TEST-1'),
           (foreign_contact, other_firm, 'person', 'client', 'Otro contacto ficticio', 'GMAIL-TEST-2');
  insert into public.crm_cases(id, firm_id, case_number, primary_contact_id, title, assigned_to, nature)
    values (matter_id, firm, 251, client_id, 'Expediente ficticio', actor, 'judicial'),
           (restricted_matter, firm, 252, client_id, 'Expediente restringido', peer, 'judicial');
  insert into public.crm_opportunities(id, firm_id, contact_id, title)
    values (lead_id, firm, client_id, 'Lead ficticio');
  insert into lex_gmail_private.connections(firm_id, user_id, mailbox, google_sub, encrypted_refresh, connected_at)
    values (firm, actor, 'fixture@test.invalid', 'fictional-google-sub', encrypted_fixture, now()),
           (firm, peer, 'fixture@test.invalid', 'fictional-google-sub', encrypted_fixture, now());
  tag := rtrim(translate(encode(sha256(convert_to(encrypted_fixture, 'UTF8')), 'base64'), '+/', '-_'), '=');

  if has_function_privilege('authenticated', 'public.lex_gmail_write_link(uuid,uuid,text,text,text,timestamptz,text,uuid,text,uuid)', 'execute')
      or has_function_privilege('anon', 'public.lex_gmail_list_links(uuid,text,uuid,integer)', 'execute')
      or has_function_privilege('service_role', 'public.lex_gmail_list_links(uuid,text,uuid,integer)', 'execute')
      or has_schema_privilege('authenticated', 'lex_gmail_private', 'usage')
      or has_schema_privilege('service_role', 'lex_gmail_private', 'usage')
      or has_table_privilege('authenticated', 'lex_gmail_private.message_links', 'select')
      or has_table_privilege('service_role', 'lex_gmail_private.message_links', 'insert') then
    raise exception 'Only narrow RPCs may cross the private schema boundary.';
  end if;

  perform set_config('request.jwt.claim.sub', admin_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_user, 'role', 'service_role')::text, true);
  set local role service_role;
  original_link := public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-1',
    'received', message_time, 'case', matter_id, 'automatic');
  if original_link is null or original_link is distinct from public.lex_gmail_write_link(firm, actor,
    tag, 'fixture-message-1', 'sent', message_time + interval '1 day', 'case', matter_id, 'manual') then
    raise exception 'First link and duplicate delivery must return the same id.';
  end if;
  if auth.uid() is distinct from admin_user
    or current_setting('request.jwt.claims', true)::jsonb->>'role' is distinct from 'service_role' then
    raise exception 'The explicit actor must not escape the service RPC into the session.';
  end if;

  begin
    perform public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-2',
      'sent', message_time, 'case', restricted_matter);
    raise exception 'Service session could write to an unassigned case.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;
  begin
    perform public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-2',
      'sent', message_time, 'contact', foreign_contact);
    raise exception 'A link could escape the source firm.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;
  begin
    perform public.lex_gmail_write_link(firm, actor, repeat('x', 43), 'fixture-message-2',
      'sent', message_time, 'contact', client_id);
    raise exception 'A stale mailbox token/tag was accepted.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;
  begin
    perform public.lex_gmail_write_link(firm, admin_user, tag, 'fixture-message-2',
      'sent', message_time, 'contact', client_id);
    raise exception 'A firm owner could act without a verified mailbox.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;
  begin
    perform public.lex_gmail_write_link(firm, peer, tag, 'fixture-message-1',
      'sent', message_time, 'lead', lead_id);
    raise exception 'Same mailbox identity could give a message two concurrent destinations.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;

  reset role;
  perform set_config('request.jwt.claim.sub', actor::text, true);
  set local role authenticated;
  select to_jsonb(g) into metadata from public.lex_gmail_list_links(firm, 'case', matter_id) g;
  if metadata is null or metadata->>'direction' is distinct from 'received'
    or metadata->>'source' is distinct from 'automatic'
    or (metadata->>'occurred_at')::timestamptz is distinct from message_time
    or metadata - 'id' - 'direction' - 'occurred_at' - 'linked_at' - 'source' <> '{}'::jsonb then
    raise exception 'History must preserve original metadata and never expose provider/mailbox fields.';
  end if;

  perform set_config('request.jwt.claim.sub', peer::text, true);
  if exists (select 1 from public.lex_gmail_list_links(firm, 'case', matter_id)) then
    raise exception 'An unassigned peer saw the case history.';
  end if;
  perform set_config('request.jwt.claim.sub', foreign_admin::text, true);
  if exists (select 1 from public.lex_gmail_list_links(firm, 'case', matter_id)) then
    raise exception 'An owner from another firm saw the case history.';
  end if;

  reset role;
  set local role service_role;
  moved_link := public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-1',
    'sent', message_time + interval '1 day', 'lead', lead_id, 'manual', original_link);
  if moved_link is null or moved_link = original_link
    or moved_link is distinct from public.lex_gmail_write_link(firm, actor, tag,
      'fixture-message-1', 'sent', message_time, 'lead', lead_id, 'manual', original_link) then
    raise exception 'Moving the link must be atomic, audited and retry-safe.';
  end if;
  id_for_contact := public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-2',
    'sent', message_time - interval '1 day', 'contact', client_id);
  reset role;

  if not exists (
    select 1 from lex_gmail_private.message_links
    where id = original_link and unlinked_by = actor and unlinked_at is not null
      and case_id = matter_id and occurred_at = message_time
  ) then raise exception 'Moving a link must retain audit history.'; end if;
  begin
    update lex_gmail_private.message_links set occurred_at = clock_timestamp() where id = original_link;
    raise exception 'History ledger allows rewriting.';
  exception when insufficient_privilege then
    if sqlerrm <> 'El historial de correo no se puede reescribir.' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', admin_user::text, true);
  set local role authenticated;
  if exists (select 1 from public.lex_gmail_list_links(firm, 'case', matter_id))
    or not exists (select 1 from public.lex_gmail_list_links(firm, 'lead', lead_id) g
      where g.id = moved_link and g.occurred_at = message_time and g.direction = 'received')
    or not exists (select 1 from public.lex_gmail_list_links(firm, 'contact', client_id) g where g.id = id_for_contact) then
    raise exception 'After a move only the new destination must see the row with the original metadata.';
  end if;

  reset role;
  update public.crm_firm_members set status = 'disabled' where firm_id = firm and user_id = actor;
  perform set_config('request.jwt.claim.sub', actor::text, true);
  set local role authenticated;
  if exists (select 1 from public.lex_gmail_list_links(firm, 'lead', lead_id))
    or exists (select 1 from public.lex_gmail_list_links(firm, 'contact', client_id)) then
    raise exception 'A former member retained Gmail history access.';
  end if;
  reset role;
  set local role service_role;
  begin
    perform public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-3',
      'sent', message_time, 'contact', client_id);
    raise exception 'A disabled member bypassed mailbox ACL.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;

  reset role;
  update public.crm_firm_members set status = 'active' where firm_id = firm and user_id = actor;
  set local role service_role;
  if public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-1',
    'received', message_time, null, null, 'manual', moved_link) is not null
    or public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-1',
      'received', message_time, null, null, 'manual', moved_link) is not null
    or public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-1',
      'received', message_time, 'lead', lead_id, 'automatic') is not null then
    raise exception 'Removing a link must be retry-safe and prevent automatic relinking.';
  end if;
  reset role;
  delete from lex_gmail_private.connections where firm_id = firm and user_id = actor;
  set local role service_role;
  begin
    perform public.lex_gmail_write_link(firm, actor, tag, 'fixture-message-3',
      'sent', message_time, 'contact', client_id);
    raise exception 'A disconnected mailbox was able to write.';
  exception when insufficient_privilege then
    if sqlerrm <> 'Correo o destino no disponible.' then raise; end if;
  end;
  reset role;
end;
$$;

rollback;
