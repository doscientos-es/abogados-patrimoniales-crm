begin;

alter table public.crm_contact_bank_accounts add column mandate_document_id uuid
  references public.crm_contact_documents(id) on delete restrict;

create unique index crm_contact_bank_accounts_mandate_document_idx
  on public.crm_contact_bank_accounts(mandate_document_id) where mandate_document_id is not null;

create function public.crm_attach_contact_bank_mandate(
  target_account_id uuid, target_document_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  account public.crm_contact_bank_accounts;
begin
  if (select auth.uid()) is null then
    raise exception 'Cuenta bancaria no disponible' using errcode = '42501';
  end if;
  select a.* into account from public.crm_contact_bank_accounts a
    where a.id = target_account_id
      and public.crm_has_firm_role(a.firm_id, array['owner','admin','lawyer']::public.crm_member_role[])
    for update;
  if not found then raise exception 'Cuenta bancaria no disponible' using errcode = '42501'; end if;

  if account.mandate_status not in ('current', 'revoked') then
    raise exception 'El estado de la cuenta debe indicar un mandato firmado o revocado' using errcode = '22023';
  end if;
  if account.mandate_document_id = target_document_id then return target_document_id; end if;
  if account.mandate_document_id is not null then
    raise exception 'La cuenta ya tiene un mandato vinculado' using errcode = '23505';
  end if;
  if not exists (
    select 1 from public.crm_contact_documents d where d.id = target_document_id
      and d.firm_id = account.firm_id and d.contact_id = account.contact_id
      and d.mime_type = 'application/pdf'
  ) then raise exception 'Elige un PDF del mismo contacto' using errcode = '22023'; end if;

  update public.crm_contact_bank_accounts set mandate_document_id = target_document_id
    where id = account.id;
  return target_document_id;
end;
$$;

revoke all on function public.crm_attach_contact_bank_mandate(uuid, uuid) from public, anon, authenticated;
grant execute on function public.crm_attach_contact_bank_mandate(uuid, uuid) to authenticated;

commit;
