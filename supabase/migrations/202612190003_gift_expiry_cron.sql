create extension if not exists pg_cron;

select cron.schedule(
  'haloia-expire-unclaimed-gifts',
  '* * * * *',
  $job$
    update public.haloia_gifts
       set status = 'expired'
     where status = 'pending_claim'
       and expires_at is not null
       and expires_at <= now();
  $job$
);
