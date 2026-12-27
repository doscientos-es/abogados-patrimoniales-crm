-- Run on a disposable migrated fixture database only.
begin;

do $$
declare
  firm uuid := gen_random_uuid();
  lawyer_id uuid := gen_random_uuid();
  staff_id uuid := gen_random_uuid();
  client_id uuid := gen_random_uuid();
  other_client_id uuid := gen_random_uuid();
  pdf_id uuid := gen_random_uuid();
  other_pdf_id uuid := gen_random_uuid();
  image_id uuid := gen_random_uuid();
  current_account public.crm_contact_bank_accounts;
  replacement public.crm_contact_bank_accounts;
begin
  insert into auth.users(id,email)
    values (lawyer_id,lawyer_id::text||'@fixture.invalid'), (staff_id,staff_id::text||'@fixture.invalid');
  insert into public.crm_profiles(id) values (lawyer_id), (staff_id) on conflict (id) do nothing;
  insert into public.crm_firms(id,name) values (firm,'Despacho de pruebas');
  insert into public.crm_firm_members(firm_id,user_id,role,status)
    values (firm,lawyer_id,'lawyer','active'),(firm,staff_id,'paralegal','active');
  perform set_config('request.jwt.claim.sub',lawyer_id::text,true);
  insert into public.crm_contacts(id,firm_id,reference,nature,relationship,display_name) values
    (client_id,firm,'TEST-'||client_id::text,'person','client','Titular'),
    (other_client_id,firm,'TEST-'||other_client_id::text,'person','client','Otro contacto');
  insert into public.crm_contact_documents(id,firm_id,contact_id,document_type,name,original_name,storage_path,mime_type,size_bytes)
    values (pdf_id,firm,client_id,'other','Mandato','mandato.pdf',firm::text||'/mandato.pdf','application/pdf',11),
      (other_pdf_id,firm,other_client_id,'other','Otro','otro.pdf',firm::text||'/otro.pdf','application/pdf',12),
      (image_id,firm,client_id,'other','Imagen','imagen.png',firm::text||'/imagen.png','image/png',13);
  execute 'set local role authenticated';
  current_account := public.crm_replace_contact_bank_account(firm,client_id,
    '{"holder":"Titular","iban":"XX00000000000001","mandate_status":"current","sepa_signed_on":"2026-01-02"}');

  begin
    perform public.crm_attach_contact_bank_mandate(current_account.id,other_pdf_id);
    raise exception 'Another contact document was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.crm_attach_contact_bank_mandate(current_account.id,image_id);
    raise exception 'A non-PDF was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.crm_attach_contact_bank_mandate(current_account.id,pdf_id);
  perform public.crm_attach_contact_bank_mandate(current_account.id,pdf_id);
  replacement := public.crm_replace_contact_bank_account(firm,client_id,
    '{"holder":"Titular","iban":"XX00000000000002","mandate_status":"pending"}');
  if not exists (select 1 from public.crm_contact_bank_accounts
    where id=current_account.id and mandate_document_id=pdf_id and valid_until is not null) then
    raise exception 'The archive lost the original mandate';
  end if;
  begin
    perform public.crm_attach_contact_bank_mandate(replacement.id,pdf_id);
    raise exception 'An unsigned account accepted a mandate';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub',staff_id::text,true);
  begin
    perform public.crm_attach_contact_bank_mandate(current_account.id,pdf_id);
    raise exception 'An unauthorized member attached a document';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
