-- El presupuesto, la provisión y la factura se leen juntos. No se modifican documentos.
create function public.crm_matter_economy(target_kind text, target_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  lead public.crm_opportunities;
  onboard public.crm_onboardings;
  matter public.crm_cases;
  active_firm uuid;
  scope_contact uuid;
  quote jsonb;
  accepted boolean;
  sent_version text;
  accepted_version text;
  selected_version text;
  quote_reference text;
  quote_cents bigint;
  amount_text text;
  result jsonb;
begin
  if auth.uid() is null or target_id is null then return null; end if;
  case target_kind
    when 'lead' then
      select * into lead from public.crm_opportunities where id=target_id;
      if not found then return null; end if;
      active_firm:=lead.firm_id; scope_contact:=lead.contact_id;
    when 'onboarding' then
      select * into onboard from public.crm_onboardings where id=target_id;
      if not found then return null; end if;
      active_firm:=onboard.firm_id; scope_contact:=onboard.contact_id;
      select * into lead from public.crm_opportunities
        where id=onboard.opportunity_id and firm_id=active_firm and contact_id=scope_contact;
    when 'case' then
      select * into matter from public.crm_cases where id=target_id;
      if not found then return null; end if;
      active_firm:=matter.firm_id; scope_contact:=matter.primary_contact_id;
      select * into onboard from public.crm_onboardings
        where firm_id=active_firm and contact_id=scope_contact and case_id=matter.id
        order by created_at,id limit 1;
      select * into lead from public.crm_opportunities
        where id=coalesce(onboard.opportunity_id,matter.opportunity_id)
          and firm_id=active_firm and contact_id=scope_contact;
    else return null;
  end case;
  if not public.crm_is_firm_member(active_firm) then return null; end if;

  quote:=lead.details->'presupuesto';
  accepted:=coalesce(lead.stage='won',false);
  sent_version:=quote->>'versionEnviada';
  accepted_version:=lead.details#>>'{aceptacion,version}';
  selected_version:=case when accepted then accepted_version else sent_version end;

  if coalesce(selected_version,'') ~ '^[1-9][0-9]{0,8}$' then
    if accepted then
      -- La aceptación pública fija los importes de la versión realmente aceptada.
      select total_cents,nullif(trim(q.quote_reference),'') into quote_cents,quote_reference
      from public.crm_quote_acceptance_links q
      where q.firm_id=active_firm and q.opportunity_id=lead.id and q.quote_version::text=selected_version
        and q.accepted_at is not null and q.total_cents>=0
      order by q.accepted_at desc limit 1;
    end if;
    if quote_cents is null then
      select v#>>'{envio,copia,instantanea,totales,total}',
             coalesce(nullif(v#>>'{envio,copia,referencia}',''),nullif(v->>'referencia',''))
        into amount_text,quote_reference
      from jsonb_array_elements(
        jsonb_build_array(quote#>'{editor,actual}') ||
        case when jsonb_typeof(quote#>'{editor,anteriores}')='array'
          then quote#>'{editor,anteriores}' else '[]'::jsonb end
      ) v
      where v->>'version'=selected_version and jsonb_typeof(v->'envio')='object' limit 1;
      if coalesce(amount_text,'') ~ '^[0-9]{1,14}$' then quote_cents:=amount_text::bigint; end if;
    end if;
    if quote_cents is null and selected_version=sent_version
      and coalesce(quote->>'importeEnviado','') ~ '^[0-9]{1,10}([.][0-9]{1,2})?$' then
      quote_cents:=((quote->>'importeEnviado')::numeric*100)::bigint;
      quote_reference:=nullif(trim(quote->>'referencia'),'');
    end if;
  end if;

  with selected_cases as (
    select c.id from public.crm_cases c
    where c.firm_id=active_firm and c.primary_contact_id=scope_contact and (
      (target_kind='case' and c.id=target_id) or
      (target_kind='onboarding' and c.id=onboard.case_id) or
      (target_kind='lead' and (
        c.opportunity_id=lead.id or exists(
          select 1 from public.crm_onboardings o where o.firm_id=active_firm
            and o.contact_id=scope_contact and o.opportunity_id=lead.id and o.case_id=c.id
        )
      ))
    )
  ), invoices as (
    select i.id,i.reference,i.status,i.kind,i.issued_on,i.total_amount,i.currency
    from public.crm_invoices i join selected_cases c on c.id=i.case_id
    where i.firm_id=active_firm and i.contact_id=scope_contact
  ), payments as (
    select p.id,p.amount
    from public.crm_invoice_payments p join invoices i on i.id=p.invoice_id
    where p.firm_id=active_firm and i.currency='EUR'
  ), receipts as (
    select r.amount,r.invoice_payment_id from public.crm_onboarding_receipts r
    join public.crm_onboardings o on o.id=r.onboarding_id
      and o.firm_id=r.firm_id and o.contact_id=scope_contact
    where r.firm_id=active_firm and (
      (target_kind='lead' and o.opportunity_id=lead.id) or
      (target_kind='onboarding' and o.id=target_id) or
      (target_kind='case' and o.case_id=target_id)
    )
  )
  select jsonb_build_object(
    'quote_cents',quote_cents,
    'quote_reference',quote_reference,
    'quote_version',case when coalesce(selected_version,'') ~ '^[1-9][0-9]{0,8}$' then selected_version::integer else null end,
    'quote_accepted',accepted,
    'receipts_cents',coalesce((select sum(amount)*100 from receipts),0)::bigint,
    'collected_cents',(coalesce((select sum(amount)*100 from payments),0) +
      coalesce((select sum(r.amount)*100 from receipts r
        where not exists(select 1 from payments p where p.id=r.invoice_payment_id)),0))::bigint,
    'non_eur_invoices',exists(select 1 from invoices i where i.currency<>'EUR'),
    'invoice_count',(select count(*) from invoices),
    'invoices',coalesce((
      select jsonb_agg(jsonb_build_object('id',i.id,'reference',i.reference,'status',i.status,
        'kind',i.kind,'date',i.issued_on,'total_cents',(i.total_amount*100)::bigint,'currency',trim(i.currency))
        order by i.issued_on desc,i.reference,i.id)
      from (select * from invoices order by issued_on desc,reference,id limit 30) i
    ),'[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.crm_matter_economy(text,uuid) from public, anon;
grant execute on function public.crm_matter_economy(text,uuid) to authenticated;
notify pgrst, 'reload schema';
