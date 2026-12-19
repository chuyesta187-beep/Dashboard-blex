alter table public.haloia_gifts drop constraint if exists haloia_gifts_product_check;
alter table public.haloia_gifts drop constraint if exists haloia_gifts_amount_check;
alter table public.haloia_gifts
  add constraint haloia_gifts_product_check
  check (product in ('premium','verified','image_host','domain_legend'));
alter table public.haloia_gifts
  add constraint haloia_gifts_amount_check
  check (
    (product='premium' and amount=20.00) or
    (product='verified' and amount=20.00) or
    (product='image_host' and amount=9.98) or
    (product='domain_legend' and amount=19.98)
  );

create or replace function public.claim_haloia_gift(p_gift_id uuid, p_recipient_user_id uuid)
returns table(gift_id uuid, sender_user_id uuid, product text, result_status text)
language plpgsql
security definer
set search_path = public
as $$
declare g public.haloia_gifts%rowtype;
begin
  select * into g from public.haloia_gifts where id=p_gift_id for update;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  if g.recipient_user_id <> p_recipient_user_id then raise exception 'NOT_RECIPIENT'; end if;
  if g.status='claimed' then
    return query select g.id,g.sender_user_id,g.product,'claimed'::text; return;
  end if;
  if g.status<>'pending_claim' then raise exception 'GIFT_NOT_AVAILABLE'; end if;
  if g.expires_at is null or now()>=g.expires_at then
    update public.haloia_gifts set status='expired' where id=g.id;
    return query select g.id,g.sender_user_id,g.product,'expired'::text; return;
  end if;
  update public.haloia_gifts set status='claimed',claimed_at=now() where id=g.id;
  return query select g.id,g.sender_user_id,g.product,'claimed'::text;
end;
$$;
revoke all on function public.claim_haloia_gift(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_haloia_gift(uuid,uuid) to service_role;
