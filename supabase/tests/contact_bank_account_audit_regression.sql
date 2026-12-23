begin;

do $$
declare
  firm uuid := gen_random_uuid();
  first_actor uuid := gen_random_uuid();
  second_actor uuid := gen_random_uuid();
  contact uuid := gen_random_uuid();
  first_account public.crm_contact_bank_accounts;
  second_account public.crm_contact_bank_accounts;
begin
  insert into auth.users(id, email)
  select actor, actor::text || '@test.invalid'
  from unnest(array[first_actor, second_actor]) actor;
  insert into public.crm_profiles(id) values (first_actor), (second_actor) on conflict (id) do nothing;
  insert into public.crm_firms(id, name) values (firm, 'Despacho ficticio');
  insert into public.crm_firm_members(firm_id, user_id, role, status)
  values (firm, first_actor, 'owner', 'active'), (firm, second_actor, 'lawyer', 'active');
  perform set_config('request.jwt.claim.sub', first_actor::text, true);
  insert into public.crm_contacts(id, firm_id, reference, nature, relationship, display_name)
  values (contact, firm, 'TEST-' || contact::text, 'person', 'client', 'Titular ficticio');

  select * into first_account from public.crm_replace_contact_bank_account(
    firm, contact, '{"holder":"Titular ficticio","iban":"XX00000000000001","mandate_status":"pending","sepa_mandate":true,"sepa_signed_on":"2026-01-01"}'
  );
  if first_account.created_by is distinct from first_actor
    or first_account.valid_until is not null or first_account.archived_at is not null
    or first_account.sepa_mandate or first_account.sepa_signed_on is not null then
    raise exception 'El alta inicial debe quedar pendiente, sin firma ni archivo';
  end if;

  perform set_config('request.jwt.claim.sub', second_actor::text, true);
  select * into second_account from public.crm_replace_contact_bank_account(
    firm, contact, '{"holder":"Titular ficticio","iban":"XX00000000000002","mandate_status":"current","sepa_mandate":false,"sepa_signed_on":"2026-01-02","bic":"FAKEXX00"}'
  );
  select * into first_account from public.crm_contact_bank_accounts where id = first_account.id;
  if first_account.valid_until is distinct from current_date
    or first_account.archived_by is distinct from second_actor or first_account.archived_at is null
    or first_account.created_by is distinct from first_actor or first_account.mandate_status <> 'pending'
    or second_account.created_by is distinct from second_actor or second_account.valid_until is not null
    or not second_account.sepa_mandate or second_account.sepa_signed_on is distinct from date '2026-01-02'
    or second_account.bic <> 'FAKEXX00' then
    raise exception 'El reemplazo debe identificar el archivo y conservar los datos de ambos mandatos';
  end if;
end
$$;

rollback;
