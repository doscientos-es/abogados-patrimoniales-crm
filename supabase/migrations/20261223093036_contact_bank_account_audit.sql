alter table public.crm_contact_bank_accounts
  add column archived_at timestamptz,
  add column archived_by uuid references public.crm_profiles(id) on delete restrict;

create function public.crm_record_contact_bank_account_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- One state determines whether the account has an active signed mandate.
    new.sepa_mandate := new.mandate_status = 'current';
    if new.mandate_status in ('pending', 'not_applicable') then
      new.sepa_signed_on := null;
    end if;
  elsif old.valid_until is null and new.valid_until is not null then
    new.archived_at := clock_timestamp();
    new.archived_by := auth.uid();
  end if;
  return new;
end;
$$;

revoke all on function public.crm_record_contact_bank_account_change() from public, anon, authenticated;

create trigger crm_bank_account_record_change
  before insert or update of valid_until on public.crm_contact_bank_accounts
  for each row execute function public.crm_record_contact_bank_account_change();
