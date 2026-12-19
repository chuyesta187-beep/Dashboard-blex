create extension if not exists pgcrypto;

create table if not exists public.haloia_gifts (
  id uuid primary key default gen_random_uuid(),
  sender_user_id uuid not null,
  recipient_user_id uuid not null,
  recipient_discord_id text not null,
  product text not null check (product = 'premium'),
  amount numeric(10,2) not null check (amount = 20.00),
  paypal_order_id text unique,
  status text not null default 'pending_payment'
    check (status in ('pending_payment','pending_claim','claimed','expired')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  expires_at timestamptz,
  claimed_at timestamptz,
  constraint haloia_gifts_not_self check (sender_user_id <> recipient_user_id)
);

create index if not exists haloia_gifts_recipient_status_idx
  on public.haloia_gifts(recipient_user_id, status);
create index if not exists haloia_gifts_expiry_idx
  on public.haloia_gifts(status, expires_at);

alter table public.haloia_gifts enable row level security;
revoke all on public.haloia_gifts from anon, authenticated;
grant all on public.haloia_gifts to service_role;

create or replace function public.claim_haloia_gift(p_gift_id uuid, p_recipient_user_id uuid)
returns table(gift_id uuid, sender_user_id uuid, product text, result_status text)
language plpgsql
security definer
set search_path = public
as $$
declare g public.haloia_gifts%rowtype;
begin
  select * into g from public.haloia_gifts
    where id = p_gift_id for update;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  if g.recipient_user_id <> p_recipient_user_id then raise exception 'NOT_RECIPIENT'; end if;
  if g.status = 'claimed' then raise exception 'ALREADY_CLAIMED'; end if;
  if g.status <> 'pending_claim' then raise exception 'GIFT_NOT_AVAILABLE'; end if;
  if g.expires_at is null or now() >= g.expires_at then
    update public.haloia_gifts set status='expired' where id=g.id;
    raise exception 'GIFT_EXPIRED';
  end if;
  update public.haloia_gifts set status='claimed', claimed_at=now() where id=g.id;
  return query select g.id, g.sender_user_id, g.product, 'claimed'::text;
end;
$$;
revoke all on function public.claim_haloia_gift(uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_haloia_gift(uuid,uuid) to service_role;
