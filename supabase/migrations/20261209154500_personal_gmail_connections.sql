-- Conexiones personales. El esquema no se expone a PostgREST y no conserva mensajes.
create schema lex_gmail_private;
revoke all on schema lex_gmail_private from public, anon, authenticated, service_role;

create table lex_gmail_private.connections (
  firm_id uuid not null,
  user_id uuid not null,
  mailbox text,
  google_sub text,
  encrypted_refresh text,
  connected_at timestamptz,
  state_hash text unique,
  state_email text,
  state_nonce text,
  encrypted_verifier text,
  state_expires_at timestamptz,
  state_claimed boolean not null default false,
  primary key (firm_id, user_id),
  foreign key (firm_id, user_id) references public.crm_firm_members(firm_id, user_id) on delete cascade,
  check (num_nonnulls(mailbox, google_sub, encrypted_refresh, connected_at) in (0, 4)),
  check (num_nonnulls(state_hash, state_email, state_nonce, encrypted_verifier, state_expires_at) in (0, 5))
);
alter table lex_gmail_private.connections enable row level security;
revoke all on lex_gmail_private.connections from public, anon, authenticated, service_role;

create function public.lex_gmail_begin(
  target_firm uuid, target_user uuid, target_email text, target_hash text,
  target_nonce text, target_verifier text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.crm_firm_members m where m.firm_id = target_firm
      and m.user_id = target_user and m.status = 'active'
  ) then return false; end if;
  insert into lex_gmail_private.connections (
    firm_id, user_id, state_email, state_hash, state_nonce, encrypted_verifier, state_expires_at
  ) values (target_firm, target_user, target_email, target_hash, target_nonce, target_verifier,
      pg_catalog.now() + interval '10 minutes')
  on conflict (firm_id, user_id) do update set
    state_email = excluded.state_email, state_hash = excluded.state_hash,
    state_nonce = excluded.state_nonce, encrypted_verifier = excluded.encrypted_verifier,
    state_expires_at = excluded.state_expires_at, state_claimed = false;
  return true;
end;
$$;

create function public.lex_gmail_claim(target_firm uuid, target_hash text)
returns jsonb language sql security definer set search_path = '' as $$
  update lex_gmail_private.connections c set state_claimed = true
   where c.firm_id = $1 and c.state_hash = $2 and not c.state_claimed
     and c.state_expires_at > pg_catalog.now()
     and exists (
       select 1 from public.crm_firm_members m where m.firm_id = c.firm_id
         and m.user_id = c.user_id and m.status = 'active'
     )
  returning pg_catalog.jsonb_build_object('user_id', c.user_id, 'email', c.state_email,
    'nonce', c.state_nonce, 'verifier', c.encrypted_verifier);
$$;

create function public.lex_gmail_complete(
  target_firm uuid, target_user uuid, target_hash text,
  target_email text, target_sub text, target_token text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update lex_gmail_private.connections c set
    mailbox = target_email, google_sub = target_sub, encrypted_refresh = target_token,
    connected_at = pg_catalog.now(),
    state_hash = null, state_email = null, state_nonce = null, encrypted_verifier = null,
    state_expires_at = null, state_claimed = false
  where c.firm_id = target_firm and c.user_id = target_user and c.state_hash = target_hash
    and c.state_claimed and c.state_expires_at > pg_catalog.now() and c.state_email = target_email
    and (c.google_sub is null or c.google_sub = target_sub)
    and exists (
      select 1 from public.crm_firm_members m where m.firm_id = c.firm_id
        and m.user_id = c.user_id and m.status = 'active'
    );
  return found;
end;
$$;

create function public.lex_gmail_connection(target_firm uuid, target_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('email', c.mailbox, 'sub', c.google_sub, 'token', c.encrypted_refresh)
  from lex_gmail_private.connections c
  where c.firm_id = $1 and c.user_id = $2 and c.encrypted_refresh is not null
    and exists (
      select 1 from public.crm_firm_members m where m.firm_id = c.firm_id
        and m.user_id = c.user_id and m.status = 'active'
    );
$$;

create function public.lex_gmail_disconnect(target_firm uuid, target_user uuid)
returns jsonb language sql security definer set search_path = '' as $$
  delete from lex_gmail_private.connections c
  where c.firm_id = $1 and c.user_id = $2
    and exists (
      select 1 from public.crm_firm_members m where m.firm_id = c.firm_id
        and m.user_id = c.user_id and m.status = 'active'
    )
  returning pg_catalog.jsonb_build_object('email', c.mailbox, 'sub', c.google_sub, 'token', c.encrypted_refresh);
$$;

revoke all on function public.lex_gmail_begin(uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.lex_gmail_claim(uuid, text) from public, anon, authenticated;
revoke all on function public.lex_gmail_complete(uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.lex_gmail_connection(uuid, uuid) from public, anon, authenticated;
revoke all on function public.lex_gmail_disconnect(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lex_gmail_begin(uuid, uuid, text, text, text, text) to service_role;
grant execute on function public.lex_gmail_claim(uuid, text) to service_role;
grant execute on function public.lex_gmail_complete(uuid, uuid, text, text, text, text) to service_role;
grant execute on function public.lex_gmail_connection(uuid, uuid) to service_role;
grant execute on function public.lex_gmail_disconnect(uuid, uuid) to service_role;
